"""Stream video as metric depth for an interactive point-lit mesh."""

from contextlib import contextmanager
import argparse
import asyncio
import io
import logging
from pathlib import Path
import subprocess
import sys
import struct
import time

import av
import numpy as np
import torch
from PIL import Image
from urllib.parse import urlsplit
import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles
from depth_pro_2 import create_model_and_transforms
from depth_pro_2.cli import inverse_metric_depth


@contextmanager
def video_input(source):
    if not source.startswith(("https://", "http://")):
        yield source
        return
    # Let yt-dlp handle range requests and stream directly to the decoder.
    command = [
        sys.executable,
        "-m",
        "yt_dlp",
        "--no-playlist",
        "--quiet",
        "--socket-timeout",
        "10",
        "-f",
        "bestvideo[height<=720][ext=mp4]/best[height<=720]",
        "-o",
        "-",
        source,
    ]
    with subprocess.Popen(command, stdout=subprocess.PIPE) as downloader:
        try:
            yield downloader.stdout
        finally:
            downloader.terminate()
            downloader.stdout.close()


def frames(source, size):
    model, transform = create_model_and_transforms("depthpro2-" + size)
    model.eval()
    stream = model.stream(mode="unbuffered")
    with video_input(source) as video, av.open(video) as media:
        start = first = None
        for frame in media.decode(video=0):
            pts = frame.time
            if pts is None:
                continue
            if first is not None:
                delay = pts - first - (time.monotonic() - start)
                if delay < -0.05:
                    continue
                if delay > 0:
                    time.sleep(min(delay, 1))
            w = min(1280, frame.width)
            h = max(2, round(frame.height * w / frame.width))
            rgb = frame.reformat(width=w, height=h, format="rgb24").to_ndarray()
            with torch.inference_mode():
                (prediction,) = stream.step(transform(rgb))
                inverse = np.ascontiguousarray(
                    inverse_metric_depth(prediction)[::4, ::4], dtype="<f4"
                )
                focal = float(prediction["focallength_px"])
            if first is None:
                start, first = time.monotonic(), pts
            yield struct.pack("<IIf", w, h, focal) + inverse.tobytes(), rgb


def app_for(source, model):
    app = FastAPI()
    busy = asyncio.Lock()

    @app.get("/config")
    def config():
        return {"hasVideo": bool(source)}

    @app.websocket("/depth")
    async def depth(socket: WebSocket):
        await socket.accept()
        origin = socket.headers.get("origin")
        if origin and urlsplit(origin).netloc != socket.headers.get("host"):
            await socket.close(code=1008)
            return
        url = socket.query_params.get("url", "")
        if url and (
            urlsplit(url).scheme != "https"
            or urlsplit(url).hostname
            not in {"www.youtube.com", "youtube.com", "m.youtube.com", "youtu.be"}
        ):
            await socket.send_text("Enter an HTTPS YouTube URL.")
            await socket.close()
            return
        if not (url or source):
            await socket.send_text("Enter a YouTube URL to start.")
            await socket.close()
            return
        async with busy:
            feed = frames(url or source, model)
            try:
                while True:
                    request = await socket.receive_text()
                    if request not in ("next", "color"):
                        break
                    item = await asyncio.to_thread(next, feed, None)
                    if item is None:
                        await socket.send_text("Video ended.")
                        break
                    packet, rgb = item
                    if request == "color":
                        image = io.BytesIO()
                        await asyncio.to_thread(
                            Image.fromarray(rgb).save, image, "JPEG", quality=88
                        )
                        packet += image.getvalue()
                    await socket.send_bytes(packet)
            except WebSocketDisconnect:
                return
            except Exception:
                logging.exception("Video depth stream failed")
                await socket.send_text("Could not read or infer depth for this video.")
                await socket.close(code=1011)
                return
            finally:
                feed.close()
            await socket.close()

    app.mount("/", StaticFiles(directory=Path(__file__).parent / "web", html=True))
    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("video", nargs="?", help="Video file or YouTube URL")
    parser.add_argument("--model", choices=("s", "b"), default="s")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8137)
    args = parser.parse_args()
    uvicorn.run(app_for(args.video, args.model), host=args.host, port=args.port)
