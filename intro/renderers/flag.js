/* Adapted from the supplied flag-fabric study: fixed UVs, constrained cloth,
   an offscreen pinned hoist and normals recomputed from the moving surface. */
export async function createFlagRenderer(canvas, {
  desktopSrc = 'assets/flag-desktop.webp',
  mobileSrc = 'assets/flag-mobile.webp',
  reducedMotion = false,
  fullBleed = true,
  interactive = false,
  onError,
} = {}) {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: false })
  if (!gl) throw new Error('Fabric rendering is unavailable')

  let destroyed = false, lost = false, playing = false, visible = !document.hidden
  let frame = 0, last = 0, accumulator = 0, time = 0, exit = 0, source = '', imageToken = 0
  let wind = .19, targetWind = .19
  let worldHeight = 600, cols = 40, rows = 24, stride = 41, imageAspect = 16/9
  let nodes = [], links = [], indices = [], positions, normals, uvs
  const buffers = [], shaders = []
  const margin = fullBleed ? 140 : -100, clothWidth = fullBleed ? 1280 : 800
  const clothHeight = () => fullBleed ? worldHeight*1.28 : clothWidth/imageAspect
  let grip = null, pointerId = null, gustUntil = 0

  function fail(error) {
    if (destroyed) return
    lost = true
    playing = false
    cancelAnimationFrame(frame); frame = 0
    canvas.dataset.state = 'fallback'
    canvas.dataset.rendering = 'false'
    canvas.dispatchEvent(new CustomEvent('renderererror', { detail: { message: error.message } }))
    onError?.(error)
  }
  function compile(type, code) {
    const shader = gl.createShader(type)
    shaders.push(shader)
    gl.shaderSource(shader, code); gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || 'Could not compile fabric shader')
    return shader
  }
  const program = gl.createProgram()
  const texture = gl.createTexture()
  try {
    gl.attachShader(program, compile(gl.VERTEX_SHADER, `
      attribute vec3 position; attribute vec3 normal; attribute vec2 uv;
      uniform float height; varying vec2 texcoord; varying vec3 surfaceNormal;
      void main() {
        vec3 p = position;
        float perspective = 1700.0 / (1700.0 - p.z);
        vec2 q = (vec2(p.x + 0.08*p.z, p.y - 0.10*p.z) - vec2(500.0, height*0.5))*perspective;
        gl_Position = vec4(q.x/500.0, -q.y/(height*0.5), -p.z/600.0, 1.0);
        texcoord = uv; surfaceNormal = normal;
      }`))
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, `
      precision mediump float; uniform sampler2D cloth; uniform float edgeCutoff;
      varying vec2 texcoord; varying vec3 surfaceNormal;
      void main() {
        // Keep overscan offscreen during the full-bleed hold, but reveal the
        // live page at the actual artwork edge as soon as the cloth exits.
        if (texcoord.x > edgeCutoff) discard;
        vec3 n = normalize(surfaceNormal); if (!gl_FrontFacing) n = -n;
        float diffuse = max(0.0, dot(n, normalize(vec3(-0.3, -0.5, 1.0))));
        float lighting = 0.80 + 0.22*diffuse;
        // Mirror complete fabric folds at tall-screen extensions rather than
        // stretching a single row of edge pixels into visible streaks.
        vec2 sampleUV = vec2(texcoord.x, 1.0-abs(1.0-mod(texcoord.y,2.0)));
        gl_FragColor = vec4(texture2D(cloth, sampleUV).rgb*lighting, 1.0);
      }`))
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('Could not link fabric renderer')
  } catch (error) {
    shaders.forEach(shader => gl.deleteShader(shader)); gl.deleteProgram(program); gl.deleteTexture(texture)
    throw error
  }
  gl.useProgram(program)
  function buffer() { const result = gl.createBuffer(); buffers.push(result); return result }
  const vertexBuffer = buffer(), normalBuffer = buffer(), uvBuffer = buffer(), indexBuffer = buffer()
  const heightUniform = gl.getUniformLocation(program, 'height')
  const edgeUniform = gl.getUniformLocation(program, 'edgeCutoff')
  function attribute(name, target, size, data, usage) {
    gl.bindBuffer(gl.ARRAY_BUFFER, target); gl.bufferData(gl.ARRAY_BUFFER, data, usage)
    const id = gl.getAttribLocation(program, name)
    gl.enableVertexAttribArray(id); gl.vertexAttribPointer(id, size, gl.FLOAT, false, 0, 0)
  }
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.uniform1i(gl.getUniformLocation(program, 'cloth'), 0)
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.clearColor(0, 0, 0, 0)

  function rebuild(mobile) {
    cols = mobile ? 28 : 40; rows = mobile ? 30 : 22; stride = cols + 1
    nodes = []; links = []; indices = []
    const count = stride*(rows + 1)
    positions = new Float32Array(count*3); normals = new Float32Array(count*3); uvs = new Float32Array(count*2)
    const height = clothHeight()
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
      const u = c/cols, v = r/rows, x = -margin + clothWidth*u, y = (v - 0.5)*height
      nodes.push({ u, v, x, y, z: 0, px: x, py: y, pz: 0, pinned: c === 0 })
      // Source width always spans the viewport width. Vertical sampling is
      // aspect-correct: tall views mirror the top/bottom red fabric,
      // while wider views crop only the top/bottom fabric.
      uvs[(r*stride + c)*2] = fullBleed ? x/1000 : u
      uvs[(r*stride + c)*2 + 1] = fullBleed ? y*imageAspect/1000 + 0.5 : v
    }
    const link = (a, b, strength) => {
      const p = nodes[a], q = nodes[b]
      links.push({ p, q, length: Math.hypot(p.x-q.x, p.y-q.y), strength })
    }
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
      const i = r*stride + c
      if (c < cols) link(i, i+1, .95)
      if (r < rows) link(i, i+stride, .95)
      if (c < cols && r < rows) {
        link(i, i+stride+1, .35); link(i+1, i+stride, .35)
        indices.push(i, i+1, i+stride, i+1, i+stride+1, i+stride)
      }
      if (c+2 <= cols) link(i, i+2, .08)
      if (r+2 <= rows) link(i, i+2*stride, .08)
    }
    attribute('position', vertexBuffer, 3, positions, gl.DYNAMIC_DRAW)
    attribute('normal', normalBuffer, 3, normals, gl.DYNAMIC_DRAW)
    attribute('uv', uvBuffer, 2, uvs, gl.STATIC_DRAW)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW)
    canvas.dataset.vertices = String(count)
    canvas.dataset.mesh = `${cols}x${rows}`
  }
  function updateTextureAspect() {
    if (!uvs) return
    for (let i=0;i<nodes.length;i++) {
      const p=nodes[i],homeX=-margin+clothWidth*p.u,homeY=(p.v-.5)*clothHeight()
      uvs[i*2]=fullBleed?homeX/1000:p.u
      uvs[i*2+1]=fullBleed?homeY*imageAspect/1000+.5:p.v
    }
    gl.bindBuffer(gl.ARRAY_BUFFER,uvBuffer)
    gl.bufferSubData(gl.ARRAY_BUFFER,0,uvs)
    canvas.dataset.imageAspect=imageAspect.toFixed(6)
    canvas.dataset.uvVerticalSpan=(worldHeight*imageAspect/1000).toFixed(6)
  }
  async function loadTexture(path) {
    if (path === source) return
    const token = ++imageToken
    const image = new Image(); image.src = path
    await image.decode()
    if (destroyed || lost || token !== imageToken) return
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
    const nextAspect=image.naturalWidth/image.naturalHeight
    const aspectChanged=Math.abs(imageAspect-nextAspect)>.001
    imageAspect=nextAspect
    if (!fullBleed && aspectChanged) rebuild(canvas.clientWidth<=760)
    updateTextureAspect()
    source = path
    canvas.dataset.texture = path
    draw()
  }
  function simulate(dt) {
    // Let the breeze gain weight gradually, rather than switching poses at
    // Continue. The cloth and its velocity remain continuous between states.
    wind += (targetWind-wind)*(1-Math.exp(-dt/.45))
    const force = playing && !reducedMotion ? Math.max(wind, performance.now() < gustUntil ? .85 : 0) : 0
    if (force) time += dt*(.72+force)
    const height = clothHeight()
    for (const p of nodes) {
      const homeX = -margin + clothWidth*p.u, homeY = (p.v-.5)*height
      if (p.pinned) { p.x=p.px=homeX; p.y=p.py=homeY; p.z=p.pz=0; continue }
      if (p === grip?.node) continue
      const amplitude = force*Math.pow(p.u, 1.18)
      const phase = 9.1*p.u - time*2.15 - 1.2*p.v
      const targetZ = amplitude*(76*Math.sin(phase) + 24*Math.sin(17*p.u-time*3.4+2.8*p.v))
      const targetY = homeY + amplitude*9*Math.sin(phase+1.1)
      const targetX = homeX - amplitude*(12+16*(.5+.5*Math.cos(phase)))
      const x=p.x, y=p.y, z=p.z, dt2=dt*dt
      p.x += (x-p.px)*.965 + (targetX-x)*26*dt2
      p.y += (y-p.py)*.965 + (targetY-y)*28*dt2
      p.z += (z-p.pz)*.965 + (targetZ-z)*48*dt2
      p.px=x; p.py=y; p.pz=z
    }
    for (let iteration=0; iteration<4; iteration++) for (const {p,q,length,strength} of links) {
      if (grip) { grip.node.x=grip.x;grip.node.y=grip.y;grip.node.z=grip.z }
      const wp=p.pinned||p===grip?.node?0:1, wq=q.pinned||q===grip?.node?0:1
      if (!wp&&!wq) continue
      const dx=q.x-p.x,dy=q.y-p.y,dz=q.z-p.z,d=Math.hypot(dx,dy,dz)
      if (d<.0001) continue
      const k=(d-length)*strength/(d*(wp+wq))
      if (wp) {p.x+=dx*k;p.y+=dy*k;p.z+=dz*k}
      if (wq) {q.x-=dx*k;q.y-=dy*k;q.z-=dz*k}
    }
  }
  function draw() {
    if (destroyed || lost || !positions || !source) return
    const turn = Math.sin(exit*Math.PI), shift=exit*1320
    for (let i=0;i<nodes.length;i++) {
      const p=nodes[i], curl=turn*65*Math.pow(p.u,5), bow=Math.sin(p.v*Math.PI)
      positions[i*3]=p.x-shift+curl*bow
      positions[i*3+1]=p.y+worldHeight*.5
      positions[i*3+2]=p.z+curl*(.3+.7*bow)
    }
    for (let r=0;r<=rows;r++) for (let c=0;c<=cols;c++) {
      const i=r*stride+c,a=(c?i-1:i)*3,b=(c<cols?i+1:i)*3,d=(r?i-stride:i)*3,e=(r<rows?i+stride:i)*3
      const ax=positions[b]-positions[a],ay=positions[b+1]-positions[a+1],az=positions[b+2]-positions[a+2]
      const bx=positions[e]-positions[d],by=positions[e+1]-positions[d+1],bz=positions[e+2]-positions[d+2]
      const nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx,len=Math.hypot(nx,ny,nz)||1
      normals[i*3]=nx/len;normals[i*3+1]=ny/len;normals[i*3+2]=nz/len
    }
    gl.useProgram(program)
    gl.bindBuffer(gl.ARRAY_BUFFER,vertexBuffer);gl.bufferSubData(gl.ARRAY_BUFFER,0,positions)
    gl.bindBuffer(gl.ARRAY_BUFFER,normalBuffer);gl.bufferSubData(gl.ARRAY_BUFFER,0,normals)
    gl.uniform1f(heightUniform,worldHeight)
    gl.uniform1f(edgeUniform,exit>0?1.0:1.1401)
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
    gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_SHORT,0)
    canvas.dataset.exit = exit.toFixed(3)
    canvas.dataset.wind = wind.toFixed(3)
    canvas.dataset.windTarget = targetWind.toFixed(3)
    canvas.dataset.time = time.toFixed(3)
  }
  function tick(now) {
    frame=0
    if (!playing || destroyed || lost || !visible) return
    accumulator += Math.min(.05,Math.max(0,(now-last)/1000));last=now
    while (accumulator>=1/60) {simulate(1/60);accumulator-=1/60}
    draw()
    frame=requestAnimationFrame(tick)
  }
  function wake() {
    if (!frame && playing && !reducedMotion && !destroyed && !lost && visible) {
      last=performance.now();frame=requestAnimationFrame(tick)
    }
    canvas.dataset.rendering = String(!!frame)
  }
  function play() { if(destroyed||lost)return;playing=true;wake() }
  function pause() {playing=false;cancelAnimationFrame(frame);frame=0;canvas.dataset.rendering='false'}
  function setWind(value) {
    if (destroyed || lost) return
    targetWind=Math.max(0,Math.min(1,Number(value)||0))
    canvas.dataset.windTarget=targetWind.toFixed(3)
  }
  function gust() { if (!reducedMotion) { gustUntil=performance.now()+1000;play() } }
  function point(event) {
    const box=canvas.getBoundingClientRect()
    return {x:(event.clientX-box.left)/box.width*1000,y:(event.clientY-box.top)/box.height*worldHeight-worldHeight*.5}
  }
  function release() {
    if(grip) { const n=grip.node;n.px=n.x;n.py=n.y;n.pz=n.z }
    grip=null
    if(pointerId!==null&&canvas.hasPointerCapture(pointerId))canvas.releasePointerCapture(pointerId)
    pointerId=null;canvas.dataset.grabbed='false'
  }
  function pointerDown(event) {
    if(!interactive||reducedMotion||!event.isPrimary||event.button!==0||pointerId!==null)return
    const pos=point(event)
    let picked=null,distance=85
    for(const p of nodes) {
      if(p.pinned)continue
      const scale=1700/(1700-p.z)
      const x=500+(p.x+.08*p.z-500)*scale,y=(p.y-.10*p.z)*scale
      const d=Math.hypot(x-pos.x,y-pos.y)
      if(d<distance){distance=d;picked=p}
    }
    if(!picked){gust();return}
    grip={node:picked,start:pos,from:{x:picked.x,y:picked.y,z:picked.z},x:picked.x,y:picked.y,z:picked.z}
    pointerId=event.pointerId;canvas.setPointerCapture(pointerId);canvas.dataset.grabbed='true';play()
  }
  function pointerMove(event) {
    if(!grip||event.pointerId!==pointerId)return
    const pos=point(event),dx=pos.x-grip.start.x,dy=pos.y-grip.start.y
    grip.x=grip.from.x+dx;grip.y=grip.from.y+dy;grip.z=grip.from.z+Math.min(65,Math.hypot(dx,dy)*.4)
    const pinY=(grip.node.v-.5)*clothHeight(),reach=clothWidth*grip.node.u*1.015
    const distance=Math.hypot(grip.x+margin,grip.y-pinY,grip.z)
    if(distance>reach){const ratio=reach/distance;grip.x=-margin+(grip.x+margin)*ratio;grip.y=pinY+(grip.y-pinY)*ratio;grip.z*=ratio}
  }
  if(interactive) {
    canvas.addEventListener('pointerdown',pointerDown)
    canvas.addEventListener('pointermove',pointerMove)
    for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(name,release)
  }
  function reset() {
    if (destroyed || lost) return
    pause();time=0;accumulator=0;exit=0;wind=targetWind=.19
    for (const p of nodes) {p.x=p.px=-margin+clothWidth*p.u;p.y=p.py=(p.v-.5)*clothHeight();p.z=p.pz=0}
    draw()
  }
  function setExit(value) {
    if (destroyed || lost) return
    exit=Math.max(0,Math.min(1,Number(value)||0));draw()
  }
  function resize() {
    if (destroyed || lost) return
    const box=canvas.getBoundingClientRect()
    if (!box.width || !box.height) return
    const mobile=box.width<=760,dpr=Math.min(devicePixelRatio||1,mobile?1.25:1.5)
    const width=Math.max(1,Math.round(box.width*dpr)),height=Math.max(1,Math.round(box.height*dpr))
    const nextWorld=box.height/box.width*1000
    const changed=width!==canvas.width||height!==canvas.height||Math.abs(nextWorld-worldHeight)>.01||!positions
    if (changed) {
      canvas.width=width;canvas.height=height;worldHeight=nextWorld
      gl.viewport(0,0,width,height);rebuild(mobile);updateTextureAspect();accumulator=0
    }
    const path=mobile?mobileSrc:desktopSrc
    if (source && path!==source) loadTexture(path).catch(fail)
    draw()
  }
  function onVisibility() {
    visible=!document.hidden
    if(!visible){release();cancelAnimationFrame(frame);frame=0;canvas.dataset.rendering='false'}else wake()
  }
  function onLost(event) {event.preventDefault();fail(new Error('Fabric graphics context was lost'))}
  canvas.addEventListener('webglcontextlost',onLost)
  document.addEventListener('visibilitychange',onVisibility)
  const observer=new ResizeObserver(resize)
  try {
    resize()
    const box=canvas.getBoundingClientRect()
    await loadTexture(box.width<=760?mobileSrc:desktopSrc)
    if (lost || destroyed || gl.isContextLost()) throw new Error('Fabric renderer became unavailable during preparation')
    canvas.dataset.state='ready';canvas.dataset.rendering='false';observer.observe(canvas);draw()
  } catch(error) {
    observer.disconnect();canvas.removeEventListener('webglcontextlost',onLost);document.removeEventListener('visibilitychange',onVisibility)
    if(interactive) {
      release();canvas.removeEventListener('pointerdown',pointerDown);canvas.removeEventListener('pointermove',pointerMove)
      for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.removeEventListener(name,release)
    }
    buffers.forEach(b=>gl.deleteBuffer(b));shaders.forEach(s=>gl.deleteShader(s));gl.deleteTexture(texture);gl.deleteProgram(program)
    throw error
  }
  function destroy() {
    if(destroyed)return
    pause();destroyed=true;imageToken++
    observer.disconnect();canvas.removeEventListener('webglcontextlost',onLost);document.removeEventListener('visibilitychange',onVisibility)
    if(interactive) {
      release();canvas.removeEventListener('pointerdown',pointerDown);canvas.removeEventListener('pointermove',pointerMove)
      for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.removeEventListener(name,release)
    }
    if(!gl.isContextLost()) {buffers.forEach(b=>gl.deleteBuffer(b));shaders.forEach(s=>gl.deleteShader(s));gl.deleteTexture(texture);gl.deleteProgram(program)}
    canvas.dataset.state='destroyed'
  }
  return {play,pause,reset,resize,destroy,setExit,setWind,gust}
}
