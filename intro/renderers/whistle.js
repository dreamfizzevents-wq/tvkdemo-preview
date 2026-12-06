/* Adapted from the supplied dust-to-whistle study. The seeded grains and
   registered solid texture share one local arrival schedule. */
export async function createWhistleRenderer(canvas, {
  src = 'assets/whistle.webp', reducedMotion = false, onComplete = () => {},
} = {}) {
  const image = new Image()
  image.src = src
  canvas.dataset.state = 'loading'
  try { await image.decode() } catch (error) { canvas.dataset.state = 'error'; throw error }

  let destroyed = false, lost = false, playing = false, progress = reducedMotion ? 1 : 0
  let frame = 0, last = 0, completed = false
  let viewHeight = 680, rectangle = [60, 47, 880, 586]
  const shaders = [], programs = [], buffers = [], textures = []
  const gl = canvas.getContext('webgl', {
    alpha: true, antialias: true, premultipliedAlpha: true,
    powerPreference: 'low-power', preserveDrawingBuffer: false,
  })
  function complete() {
    playing = false
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    canvas.dataset.state = lost || !gl ? 'fallback' : 'complete'
    if (!completed && !destroyed) { completed = true; onComplete() }
  }
  const record = () => {
    canvas.dataset.progress = progress.toFixed(4)
    canvas.dataset.playing = String(playing)
  }
  function freeResources() {
    if (!gl || lost) return
    buffers.forEach(buffer => gl.deleteBuffer(buffer))
    textures.forEach(texture => gl.deleteTexture(texture))
    programs.forEach(program => gl.deleteProgram(program))
    shaders.forEach(shader => gl.deleteShader(shader))
  }
  const imageVS = `attribute vec2 corner;uniform float height;uniform vec4 rect;varying vec2 uv;
    void main(){uv=corner;vec2 p=rect.xy+corner*rect.zw;gl_Position=vec4((p.x-500.0)/500.0,-(p.y-height*0.5)/(height*0.5),0.0,1.0);}`
  const imageFS = `precision mediump float;uniform sampler2D image;uniform float progress;varying vec2 uv;
    void main(){vec4 color=texture2D(image,uv);float start=0.04+0.46*uv.x;float arrive=smoothstep(start+0.34,start+0.44,progress);float a=color.a*arrive;gl_FragColor=vec4(color.rgb*a,a);}`
  const particleVS = `attribute vec2 home;attribute vec2 origin;attribute vec4 color;attribute vec3 variation;
    uniform float progress;uniform float height;uniform float scale;uniform vec4 rect;varying vec4 grain;
    void main(){
      float start=0.04+0.46*home.x;float t=clamp((progress-start)/0.44,0.0,1.0);
      float free=pow(1.0-t,2.4);float swirl=sin(t*3.14159265);
      vec2 target=rect.xy+home*rect.zw;
      vec2 cloud=vec2(origin.x*1000.0,origin.y*height);
      vec2 curl=vec2(cos(variation.x+t*4.0),sin(variation.x+t*3.0))*swirl*variation.y;
      vec2 p=target+(cloud-target)*free+curl;
      gl_Position=vec4((p.x-500.0)/500.0,-(p.y-height*0.5)/(height*0.5),0.0,1.0);
      gl_PointSize=max(1.0,(variation.z+sin(t*3.14159265)*0.7)*scale);
      float opacity=(0.40+0.60*smoothstep(0.0,0.5,t))*(1.0-smoothstep(0.78,1.0,t));
      grain=vec4(color.rgb,color.a*opacity);
    }`
  const particleFS = `precision mediump float;varying vec4 grain;
    void main(){float edge=1.0-smoothstep(0.22,0.5,length(gl_PointCoord-vec2(0.5)));float a=grain.a*edge;gl_FragColor=vec4(grain.rgb*a,a);}`

  let solid, dust, attributes, quad, imageUniforms, dustUniforms, particleCount = 0
  const uniforms = program => Object.fromEntries(['progress', 'height', 'scale', 'rect', 'image'].map(name => [name, gl.getUniformLocation(program, name)]))
  if (gl) {
    try {
      const compile = (type, code) => {
        const shader = gl.createShader(type)
        shaders.push(shader)
        gl.shaderSource(shader, code); gl.compileShader(shader)
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader))
        return shader
      }
      const makeProgram = (vertex, fragment) => {
        const program = gl.createProgram(); programs.push(program)
        gl.attachShader(program, compile(gl.VERTEX_SHADER, vertex))
        gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment)); gl.linkProgram(program)
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('Could not prepare whistle renderer')
        return program
      }
      solid = makeProgram(imageVS, imageFS); dust = makeProgram(particleVS, particleFS)
      const samples = document.createElement('canvas')
      samples.width = matchMedia('(max-width: 760px)').matches ? 180 : 240
      samples.height = Math.round(samples.width / (image.naturalWidth / image.naturalHeight))
      const context = samples.getContext('2d', { willReadFrequently: true })
      context.drawImage(image, 0, 0, samples.width, samples.height)
      const pixels = context.getImageData(0, 0, samples.width, samples.height).data
      let seed = 9173
      const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 }
      const homes = [], origins = [], colors = [], variations = []
      for (let y = 0; y < samples.height; y++) for (let x = 0; x < samples.width; x++) {
        const i = (y * samples.width + x) * 4
        if (pixels[i + 3] < 40) continue
        homes.push((x + .5) / samples.width, (y + .5) / samples.height)
        origins.push(.5 + (random() + random() + random() - 1.5) * .31, .5 + (random() + random() + random() - 1.5) * .29)
        colors.push(pixels[i] / 255, pixels[i + 1] / 255, pixels[i + 2] / 255, pixels[i + 3] / 255)
        variations.push(random() * Math.PI * 2, 14 + random() * 42, 1.1 + random() * 1.8)
      }
      particleCount = homes.length / 2
      const makeBuffer = data => {
        const buffer = gl.createBuffer(); buffers.push(buffer)
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW)
        return buffer
      }
      attributes = [['home', 2, makeBuffer(homes)], ['origin', 2, makeBuffer(origins)], ['color', 4, makeBuffer(colors)], ['variation', 3, makeBuffer(variations)]]
      quad = makeBuffer([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1])
      const texture = gl.createTexture(); textures.push(texture)
      gl.bindTexture(gl.TEXTURE_2D, texture); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      imageUniforms = uniforms(solid); dustUniforms = uniforms(dust)
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.clearColor(0, 0, 0, 0)
      canvas.dataset.renderer = 'webgl'
      canvas.dataset.particles = String(particleCount)
    } catch (error) {
      freeResources()
      canvas.dataset.state = 'fallback'
      canvas.dataset.renderer = 'fallback'
      solid = null
    }
  } else { canvas.dataset.renderer = 'fallback' }

  function bind(program, name, size, buffer) {
    const location = gl.getAttribLocation(program, name)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0)
  }
  function draw() {
    record()
    if (destroyed || lost || !solid) return
    gl.clear(gl.COLOR_BUFFER_BIT); gl.useProgram(dust)
    for (const [name, size, buffer] of attributes) bind(dust, name, size, buffer)
    gl.uniform1f(dustUniforms.progress, progress); gl.uniform1f(dustUniforms.height, viewHeight)
    gl.uniform1f(dustUniforms.scale, canvas.width / 1000); gl.uniform4fv(dustUniforms.rect, rectangle)
    gl.drawArrays(gl.POINTS, 0, particleCount)
    for (const [name] of attributes) gl.disableVertexAttribArray(gl.getAttribLocation(dust, name))
    gl.useProgram(solid); bind(solid, 'corner', 2, quad)
    gl.uniform1f(imageUniforms.progress, progress); gl.uniform1f(imageUniforms.height, viewHeight)
    gl.uniform4fv(imageUniforms.rect, rectangle); gl.uniform1i(imageUniforms.image, 0)
    gl.drawArrays(gl.TRIANGLES, 0, 6); gl.disableVertexAttribArray(gl.getAttribLocation(solid, 'corner'))
  }
  function resize() {
    if (destroyed) return
    const bounds = canvas.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return
    const dpr = Math.min(devicePixelRatio || 1, 1.5)
    canvas.width = Math.max(1, Math.round(bounds.width * dpr)); canvas.height = Math.max(1, Math.round(bounds.height * dpr))
    viewHeight = bounds.height / bounds.width * 1000
    const aspect = image.naturalWidth / image.naturalHeight
    const width = Math.min(900, viewHeight * .91 * aspect), height = width / aspect
    rectangle = [(1000 - width) / 2, (viewHeight - height) / 2, width, height]
    if (gl && !lost) gl.viewport(0, 0, canvas.width, canvas.height)
    draw()
  }
  function pause() {
    playing = false; cancelAnimationFrame(frame); frame = 0
    if (!destroyed) canvas.dataset.state = progress >= 1 ? 'complete' : 'paused'
    record()
  }
  function tick(now) {
    frame = 0
    if (!playing || destroyed) return
    const dt = Math.max(0, Math.min(.06, (now - last) / 1000)); last = now
    progress = Math.min(1, progress + dt / 2.6)
    draw()
    if (progress >= 1) { complete(); record() }
    else frame = requestAnimationFrame(tick)
  }
  function play() {
    if (destroyed || playing) return
    if (reducedMotion || lost || !solid) { progress = 1; draw(); complete(); record(); return }
    if (progress >= 1) { complete(); record(); return }
    playing = true; canvas.dataset.state = 'playing'; last = performance.now(); record()
    frame = requestAnimationFrame(tick)
  }
  function reset() {
    if (destroyed) return
    pause(); completed = false; progress = reducedMotion ? 1 : 0
    canvas.dataset.state = solid && !lost ? 'paused' : 'fallback'; draw()
  }
  function setProgress(value) {
    if (destroyed) return
    pause(); progress = Math.max(0, Math.min(1, Number(value) || 0)); draw()
    if (progress >= 1) { complete(); record() }
    else completed = false
  }
  function contextLost(event) {
    event.preventDefault(); lost = true; pause(); canvas.dataset.state = 'fallback'
    if (!completed) { progress = 1; complete(); record() }
  }
  canvas.addEventListener('webglcontextlost', contextLost)
  const observer = new ResizeObserver(resize); observer.observe(canvas)
  resize(); canvas.dataset.state = solid ? 'paused' : 'fallback'; record()
  return {
    play, pause, reset, resize, setProgress,
    destroy() {
      if (destroyed) return
      pause(); destroyed = true; observer.disconnect()
      canvas.removeEventListener('webglcontextlost', contextLost)
      freeResources(); canvas.dataset.state = 'destroyed'
    },
  }
}
