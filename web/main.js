const el = id => document.getElementById(id);
const canvas = document.querySelector("canvas");
const status = el("status");

async function start() {
  const gl = canvas.getContext("webgl2", {alpha: false, antialias: false});
  if (!gl) throw Error("WebGL 2 is required.");
  const program = gl.createProgram();
  const response = await fetch("mesh.frag");
  if (!response.ok) throw Error("Could not load mesh.frag.");
  for (const [type, source] of [
    [gl.VERTEX_SHADER, `#version 300 es
    out vec2 uv;
    void main(){
      uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
      gl_Position=vec4(uv*2.-1.,0.,1.);
    }`], [gl.FRAGMENT_SHADER, await response.text()]
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const u = Object.fromEntries("useColor sourceMap marker resolution lampUV focal distanceM strength shadow".split(" ")
    .map(name => [name, gl.getUniformLocation(program, name)]));
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, 1, 1, 0, gl.RED, gl.FLOAT, new Float32Array(1));
  gl.uniform1i(u.sourceMap,1);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,1,1,0,gl.RGB,gl.UNSIGNED_BYTE,new Uint8Array(3));
  gl.activeTexture(gl.TEXTURE0);
  let hasColor = false;
  let x = .35, y = .65, focal = 820, live = false, queued = false;
  function draw() {
    queued = false;
    const distance = 10 ** Number(el("distance").value);
    el("meters").value = distance.toFixed(distance < 1 ? 3 : 2) + " m";
    el("power").value = el("strength").value + "%";
    const color = parseInt(el("shadow").value.slice(1), 16);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(u.resolution, canvas.width, canvas.height);
    gl.uniform2f(u.lampUV, x, y);
    gl.uniform1f(u.focal, focal);
    gl.uniform1f(u.distanceM, distance);
    gl.uniform1f(u.strength, el("strength").value / 100);
    gl.uniform3f(u.shadow, (color >> 16)/255, ((color >> 8)&255)/255, (color&255)/255);
    gl.uniform1i(u.marker, el("marker").checked);
    if (!live) { gl.clear(gl.COLOR_BUFFER_BIT); return; }
    gl.uniform1i(u.useColor, hasColor && el("sourceColor").checked);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function redraw() {
    if (!queued) { queued = true; requestAnimationFrame(draw); }
  }
  const clamp = v => Math.max(0, Math.min(1, v));
  function place(e) {
    const rect = canvas.getBoundingClientRect();
    x = clamp((e.clientX - rect.left)/rect.width);
    y = clamp(1 - (e.clientY - rect.top)/rect.height);
    redraw();
  }
  canvas.tabIndex = 0;
  canvas.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    place(e);
  };
  canvas.onpointermove = e => { if (canvas.hasPointerCapture(e.pointerId)) place(e); };
  canvas.onkeydown = e => {
    const step = {ArrowLeft:[-.01,0], ArrowRight:[.01,0], ArrowUp:[0,.01], ArrowDown:[0,-.01]}[e.key];
    if (step) { e.preventDefault(); x=clamp(x+step[0]); y=clamp(y+step[1]); redraw(); }
  };
  document.querySelector("section").oninput = redraw;
  draw();
  let current;
  function openVideo(url) {
    if (current) current.close();
    live = false;
    draw();
    status.textContent = "Opening video and loading Depth Pro 2…";
    const endpoint = new URL("/depth", location.href);
    endpoint.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    if (url) endpoint.searchParams.set("url", url);
    const socket = new WebSocket(endpoint);
    current = socket;
    socket.binaryType = "arraybuffer";
    el("colorControl").hidden=false;
    const next = () => socket.send(el("sourceColor").checked ? "color" : "next");
    socket.onopen = () => { if (socket === current) next(); };
    socket.onmessage = async ({data}) => {
      if (current !== socket) return;
      if (typeof data === "string") { status.textContent = data; return; }
      const header = new DataView(data);
      const w = header.getUint32(0,true), h = header.getUint32(4,true);
      focal = header.getFloat32(8,true);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width=w; canvas.height=h; canvas.style.aspectRatio=w+"/"+h;
      }
      const dw=Math.ceil(w/4), dh=Math.ceil(h/4), end=12+4*dw*dh;
      gl.texImage2D(gl.TEXTURE_2D,0,gl.R32F,dw,dh,0,gl.RED,gl.FLOAT,new Float32Array(data,12,dw*dh));
      hasColor=data.byteLength>end;
      if(hasColor){
        const image=await createImageBitmap(new Blob([data.slice(end)],{type:"image/jpeg"}));
        if (current !== socket) { image.close(); return; }
        gl.activeTexture(gl.TEXTURE1);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,image);
        image.close();
        gl.activeTexture(gl.TEXTURE0);
      }
      live=true; status.textContent=""; draw(); if (socket.readyState === WebSocket.OPEN) next();
    };
    socket.onclose = () => { if (socket === current && (!status.textContent || status.textContent.startsWith("Opening"))) status.textContent="Live stream closed."; };
  }
  el("videoForm").onsubmit = event => {
    event.preventDefault();
    openVideo(el("videoUrl").value.trim());
  };
  const config = await fetch("/config").then(response => response.json());
  if (config.hasVideo) openVideo("");
  else status.textContent = "Enter a YouTube URL to start.";

}
start().catch(e => { status.textContent = e.message; });
