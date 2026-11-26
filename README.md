# Raking Mesh

Play a video as a depth mesh and move a point light through it. Apple's Depth Pro 2 estimates depth as the video plays. The browser reconstructs the visible surface, draws a wire mesh and lights it under your pointer. Dragging the light or adjusting its distance updates the shading immediately, independently of the next inference result.

![A point light moves across the wire mesh of a street, illuminating the road and nearby buildings.](assets/raking-mesh.gif)

## Run

Use Python 3.11 or newer, Git, a WebGL 2 browser and a PyTorch installation suitable for your inference device. A GPU is recommended. The first playback downloads the selected Depth Pro 2 weights.

```sh
python3 -m venv .venv
. .venv/bin/activate
# On the tested NVIDIA CUDA 13.0 setup, install the matching wheels first:
# pip install torch==2.13.0 torchvision==0.28.0 --index-url https://download.pytorch.org/whl/cu130
pip install -r requirements-live.txt
python live.py
```

Open **http://localhost:8137/**, paste a YouTube video URL and select **Play video**. YouTube availability depends on yt-dlp and access from the host machine. To start with a local file, run `python live.py path/to/video.mp4` instead. Select the larger model with `--model b`. For a browser on another machine on your trusted LAN, use `./start.sh` to listen on all interfaces and `./stop.sh` to stop it.

## Move the light

Drag on the mesh to position the light. The logarithmic distance slider moves it along the viewing ray. Adjust the light strength or the shadow color, toggle the light marker, or enable **Lit video color** to illuminate the wires with colors from the same video frame. Arrow keys make small adjustments when the mesh has focus.

The server processes one viewer at a time and skips late video frames. It sends the focal length and inverse depth sampled every fourth pixel, plus a matching JPEG only when video color is enabled. The mesh renders at the video dimensions up to 1280 pixels wide. Shadows are estimated from the visible depth surface. The stream is silent.

## License

The renderer and server in this repository are MIT licensed. The estimator and weights are obtained separately. See Apple's [Depth Pro 2 repository](https://github.com/apple-aiml-research/ml-depth-pro-2) and [model license](https://github.com/apple-aiml-research/ml-depth-pro-2/blob/main/LICENSE_MODEL) for the terms governing the model, including the research-use condition.
