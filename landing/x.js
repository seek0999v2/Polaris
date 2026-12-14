// polaris.fm: the scene. One small fragment shader, drawn at low resolution and scaled up with hard pixel edges:
// the north star breathing in a void, dithered to 1-bit like an old monitor, with drifting fog, two slow dot rings,
// a perspective grid sinking into the dark, scanlines, grain and the odd glitch. It leans toward the pointer.
(() => {
  const canvas = document.getElementById('c');
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'low-power' });
  if (!gl) { document.documentElement.classList.add('nogl'); return; }
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
  const FS = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 R; uniform float T; uniform vec2 M; uniform float G;
float h(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*n(p);p=p*2.07+vec2(1.7,9.2);a*=.5;}return s;}
float b2(vec2 a){a=floor(a);return fract(a.x/2.+a.y*a.y*.75);}
float bayer(vec2 a){return b2(.25*a)*.0625+b2(.5*a)*.25+b2(a);}
void main(){
  vec2 px=gl_FragCoord.xy;
  // the glitch: now and then a band of rows slides sideways
  float band=floor(px.y/5.);
  float tear=G*step(.86,h(vec2(band,floor(T*9.))));
  px.x+=tear*(h(vec2(band,T))-.5)*40.;
  vec2 uv=(px-.5*R)/min(R.x,R.y); // the scene fits the narrow side, so phones held upright see it whole
  vec2 cam=uv+M*.035;
  vec2 s=cam-vec2(0.,.06)-M*.02;
  float r=length(s);
  float breathe=.82+.18*sin(T*.9)+.04*sin(T*7.3);
  // the star: a soft core and four long thin arms
  float core=exp(-r*r*1400.)*1.6+exp(-r*9.)*.34;
  float arm=exp(-abs(s.y)*320.)*exp(-abs(s.x)*6.5)+exp(-abs(s.x)*320.)*exp(-abs(s.y)*6.5);
  float diag=(exp(-abs(s.x-s.y)*300.)+exp(-abs(s.x+s.y)*300.))*exp(-r*14.)*.35;
  float star=(core+arm*.8+diag)*breathe;
  // fog, folding over itself
  vec2 q=cam*1.6;
  float f=fbm(q+vec2(T*.025,-T*.018)+fbm(q*1.4-T*.02)*1.3);
  float fog=smoothstep(.48,1.,f)*.42*smoothstep(1.,.1,r);
  // two dot rings turning opposite ways
  float a=atan(s.y,s.x);
  float ring1=smoothstep(.0045,.0,abs(r-.30))*step(.55,fract((a+T*.06)*7.639));
  float ring2=smoothstep(.003,.0,abs(r-.47))*step(.82,fract((a-T*.035)*11.459))*.7;
  float tick=smoothstep(.012,.0,abs(r-.47))*step(.985,fract((a-T*.035)*1.909))*.9;
  // the grid: a floor in perspective, fading into the dark
  float y=-cam.y-.2;
  float grid=0.;
  if(y>0.){float z=.35/y;vec2 g=vec2(cam.x*z,z+T*.35);vec2 w=abs(fract(g)-.5);float line=max(smoothstep(.43,.5,w.x),smoothstep(.40,.5,w.y));grid=line*smoothstep(0.,.45,y)*exp(-z*.08)*.34;}
  // a few far stars, each twinkling on its own clock
  vec2 cell=floor(px/3.);float sh=h(cell);
  float far=step(.9965,sh)*step(.6,sin(T*(.6+sh*3.)+sh*40.)*.5+.5)*step(1.,mod(px.x,3.))*step(1.,mod(px.y,3.));
  // a slow bright bar rolling up the screen, like an old monitor
  float roll=exp(-pow(fract(uv.y*.5-T*.045)-.5,2.)*240.)*.06;
  float v=star+fog+ring1*.8+ring2+tick+grid+roll;
  // grain and scanlines, then 1-bit by an ordered dither
  v+=(h(px+fract(T*7.)*91.)-.5)*.05;
  v=max(0.,v-.045); // the void stays black; only light gets dithered
  v*=.82+.18*step(1.,mod(px.y,2.));
  v*=smoothstep(1.45,.35,length(uv));
  float on=max(step(bayer(px)+.01,v),far); // +.01: black stays black (the lowest threshold is 0) // +.01: black stays black (the lowest threshold is 0)
  vec3 ink=mix(vec3(.82,.92,1.),vec3(.78,.55,1.),tear);
  vec3 col=mix(vec3(.008,.008,.012),ink,on);
  gl_FragColor=vec4(col,1.);
}`;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  let prog;
  try {
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  } catch (e) { document.documentElement.classList.add('nogl'); return; }
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = { R: gl.getUniformLocation(prog, 'R'), T: gl.getUniformLocation(prog, 'T'), M: gl.getUniformLocation(prog, 'M'), G: gl.getUniformLocation(prog, 'G') };

  // chunky pixels: about 300 of them across the short side, whatever the screen
  function size() {
    const w = innerWidth, h = innerHeight, px = Math.max(2, Math.round(Math.min(w, h) / 300));
    canvas.width = Math.ceil(w / px); canvas.height = Math.ceil(h / px);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(U.R, canvas.width, canvas.height);
  }
  size(); addEventListener('resize', size);

  // the pointer pulls the view a little; it eases there
  const want = [0, 0], at = [0, 0];
  const point = (x, y) => { want[0] = (x / innerWidth) * 2 - 1; want[1] = -((y / innerHeight) * 2 - 1); };
  addEventListener('pointermove', (e) => point(e.clientX, e.clientY), { passive: true });
  addEventListener('pointerdown', (e) => point(e.clientX, e.clientY), { passive: true });
  addEventListener('pointerleave', () => { want[0] = want[1] = 0; });

  // glitches come in short bursts, a few seconds apart
  let glitchUntil = 0, nextGlitch = 2500;
  const t0 = performance.now();
  function frame(now) {
    const t = (now - t0) / 1000;
    if (!still && now - t0 > nextGlitch) { glitchUntil = now + 90 + Math.random() * 160; nextGlitch = now - t0 + 3000 + Math.random() * 6000; }
    at[0] += (want[0] - at[0]) * 0.05; at[1] += (want[1] - at[1]) * 0.05;
    gl.uniform1f(U.T, still ? t * 0.15 : t);
    gl.uniform2f(U.M, at[0], at[1]);
    gl.uniform1f(U.G, now < glitchUntil ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
