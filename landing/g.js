// polaris.fm: the scene. One full-screen WebGL shader, raymarched: a black-glass compass star (the Polaris mark in 3D)
// turning over a mirror floor, with shards orbiting it, lit by three studio strips, thin-film colour on the glancing
// edges, fog, grain. The pointer leans it; a drag spins it. Resolution drops on its own if the device struggles.
// The floor is a plane solved directly and the objects are only marched inside their bounding sphere, which keeps it
// light enough for phones. <body data-scene="links"> moves the star aside and dims it for the links page. Nothing is loaded from anywhere else.
(() => {
  const canvas = document.getElementById('c');
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  if (!gl) { document.documentElement.classList.add('nogl'); return; }
  const LINKS = document.body.dataset.scene === 'links';
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
  const FS = `
precision highp float;
uniform vec2 R; uniform float T; uniform vec2 M; uniform float SPIN; uniform float INTRO; uniform float SIDE; uniform float DIM;
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*vnoise(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return v;}
float smin(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}
float spike(vec3 p,vec3 s){vec3 q=abs(p)/s;return (q.x+q.y+q.z-1.)*min(s.x,min(s.y,s.z))*.57735;}
float oct(vec3 p,float s){p=abs(p);return (p.x+p.y+p.z-s)*.57735;}
float star(vec3 p){
  float d=spike(p,vec3(.8,.1,.1));
  d=smin(d,spike(p,vec3(.1,1.12,.1)),.04);
  d=smin(d,spike(p,vec3(.1,.1,.3)),.04);
  vec3 q=p; q.xy*=rot(.785398);
  d=smin(d,spike(q,vec3(.42,.055,.055)),.03);
  d=smin(d,spike(q,vec3(.055,.42,.055)),.03);
  return d;
}
float torus(vec3 p,vec2 t){vec2 q=vec2(length(p.xz)-t.x,p.y);return length(q)-t.y;}
vec3 orient(vec3 p){
  p.xz*=rot(SPIN+T*.22+M.x*.9);
  p.yz*=rot(.16*sin(T*.31)+M.y*.5);
  p.xy*=rot(.05*sin(T*.23));
  return p;
}
// x: distance, y: material (1 star, 2 chrome). The floor is a plane, worked out directly in main().
vec3 C;
vec2 map(vec3 p){
  vec3 q=p-C;
  // slightly rounded edges: sharp ones sparkle and alias as the star turns
  vec2 r=vec2(star(orient(q)/1.22)*1.22-.012,1.);
  vec3 a=q; a.yz*=rot(1.15+T*.21); a.xy*=rot(.35);
  vec3 b=q; b.xy*=rot(-.9+T*.17); b.yz*=rot(.5);
  float s=min(torus(a,vec2(1.28,.017)),torus(b,vec2(1.46,.014)));
  for(int i=0;i<4;i++){
    float f=float(i);
    float an=T*(.09+.025*f)+f*2.39;
    float rad=2.05+.4*fract(f*.618);
    vec3 o=vec3(cos(an)*rad,.7*sin(f*1.7+T*.23),sin(an)*rad);
    vec3 k=q-o; k.xy*=rot(T*.5+f); k.yz*=rot(T*.37+f*.7);
    s=min(s,oct(k,.05+.035*fract(f*.37))-.008);
  }
  if(s<r.x) r=vec2(s,2.);
  return r;
}
vec3 normal(vec3 p){vec2 e=vec2(.0025,-.0025);return normalize(e.xyy*map(p+e.xyy).x+e.yyx*map(p+e.yyx).x+e.yxy*map(p+e.yxy).x+e.xxx*map(p+e.xxx).x);}
// everything but the floor lives inside this sphere; rays that miss it skip the marching entirely
const float BR=2.95;
vec2 sphere(vec3 ro,vec3 rd){vec3 o=ro-C;float b=dot(o,rd),c=dot(o,o)-BR*BR,h=b*b-c;if(h<0.)return vec2(-1.);h=sqrt(h);return vec2(-b-h,-b+h);}
vec2 march(vec3 ro,vec3 rd,int steps){
  vec2 bs=sphere(ro,rd);
  if(bs.y<0.) return vec2(1e5,-1.);
  float t=max(bs.x,0.),m=-1.;
  for(int i=0;i<72;i++){
    if(i>=steps) break;
    vec2 h=map(ro+rd*t);
    if(h.x<.0016*t){m=h.y;break;}
    t+=h.x*.9;
    if(t>bs.y) break;
  }
  return vec2(t,m);
}
// the studio: a dark room, one broad soft panel above and two soft vertical strips; only ever seen in reflections
vec3 env(vec3 d){
  vec3 col=vec3(.0004,.00045,.0006)+vec3(.002,.0022,.003)*max(d.y,0.);
  col+=vec3(.75,.78,.85)*smoothstep(.5,.95,d.y)*.45;
  float az=atan(d.x,d.z);
  float s1=smoothstep(.22,.0,abs(az-1.15))*smoothstep(-.4,.15,d.y)*smoothstep(.8,.4,d.y);
  float s2=smoothstep(.18,.0,abs(az+1.9))*smoothstep(-.3,.2,d.y)*smoothstep(.85,.45,d.y);
  col+=vec3(.9,.92,.96)*s1*.75+vec3(.7,.76,.88)*s2*.55;
  return col;
}
vec3 film(float c){return .5+.5*cos(6.28318*(vec3(0.,.33,.67)+c));}
vec3 shadeGlass(vec3 p,vec3 rd,vec3 n,float shard){
  float ndv=max(dot(n,-rd),0.);
  float fr=pow(1.-ndv,5.);
  float F=mix(shard>.5?.16:.05,.5,fr);
  vec3 rf=reflect(rd,n);
  vec3 col=env(rf)*F*smoothstep(.0,.35,ndv);
  // thin-film colour only on the chrome (rings and shards); the star stays black glass
  col+=film(fr*1.3+dot(n,vec3(.3,.5,.2))*.5+T*.03)*smoothstep(.3,.8,fr)*(1.-smoothstep(.85,1.,fr))*shard*.12;
  // a soft key light from the upper right and a cool rim from behind, both broad so they glide instead of flash
  vec3 L=normalize(vec3(.55,.75,.45));
  col+=vec3(1.,.97,.93)*pow(max(dot(rf,L),0.),shard>.5?24.:14.)*(shard>.5?.55:.45);
  col+=vec3(.7,.78,.95)*pow(max(dot(rf,normalize(vec3(-.6,.25,-.8))),0.),10.)*.25;
  col+=vec3(.002,.0021,.0026)+vec3(.018,.019,.024)*max(dot(n,L),0.)*(1.-fr);
  return min(col,vec3(1.));
}
void main(){
  vec2 uv=(gl_FragCoord.xy-.5*R)/R.y;
  C=vec3(SIDE,.08+.05*sin(T*.7),0.);
  float port=R.x<R.y?1.:0.;
  float dist=mix(6.4,12.,port)*(1.+DIM*.3)*mix(1.5,1.,INTRO);
  vec3 ro=vec3(0.,.25,dist);
  ro.xz*=rot(-.1+M.x*.12); ro.y+=M.y*.25;
  vec3 ta=vec3(0.,-.05,0.);
  vec3 ww=normalize(ta-ro),uu=normalize(cross(ww,vec3(0.,1.,0.))),vv=cross(uu,ww);
  vec3 rd=normalize(uv.x*uu+uv.y*vv+1.9*ww);

  vec2 sc=uv-vec2(SIDE*.28,.02);
  vec2 fq=uv*1.7+vec2(T*.018,-T*.011);
  float smoke=fbm(fq+1.4*vnoise(fq*.6-T*.02));
  vec3 bg=vec3(.0005,.00055,.0008)+vec3(.016,.017,.022)*smoke*smoke*exp(-length(sc)*1.3);
  vec2 e=sc*vec2(1.,2.8); float er=length(e), ea=atan(e.y,e.x)/6.28318;
  float orbits=0.;
  for(int i=0;i<3;i++){float f=float(i);float rr=.62+.2*f;
    orbits+=smoothstep(1.5/R.y,0.,abs(er-rr))*step(.45,fract(ea*(36.+f*20.)+T*.01*(f+1.)*(mod(f,2.)*2.-1.)))*(.9-f*.22);}
  bg+=vec3(.022,.024,.03)*orbits;
  vec3 haze=vec3(.011,.012,.016)*exp(-length(sc*vec2(1.,1.25))*2.4);
  vec3 col=bg;

  const float FLOOR=-1.45;
  float tf=rd.y<0.?(FLOOR-ro.y)/rd.y:1e5;
  vec2 h=march(ro,rd,72);
  if(h.y>0.&&h.x<tf){
    vec3 p=ro+rd*h.x;
    col=shadeGlass(p,rd,normal(p),h.y-1.);
    col=mix(col,bg,1.-exp(-.003*h.x*h.x));
  }else if(tf<1e4){
    // the floor: a dark mirror, the reflection softening and fading with distance
    vec3 p=ro+rd*tf, n=vec3(0.,1.,0.), rr=reflect(rd,n);
    vec3 refl=vec3(0.);
    vec2 h2=march(p,rr,32);
    if(h2.y>0.){vec3 p2=p+rr*h2.x;refl=shadeGlass(p2,rr,normal(p2),h2.y-1.)*exp(-h2.x*.35);}
    float fr=pow(1.-max(-rd.y,0.),5.);
    col=refl*mix(.28,.7,fr);
    col+=vec3(.006,.0065,.008)*exp(-length(p.xz-vec2(SIDE,0.))*.5);
    col=mix(col,bg,smoothstep(5.,14.,tf));
  }
  col+=haze;
  // grade: filmic, then vignette, grain and the intro fade
  col*=1.3-DIM*.6;
  col=clamp(col*(2.51*col+.03)/(col*(2.43*col+.59)+.14),0.,1.); col=pow(col,vec3(.4545));
  col*=1.-.55*dot(uv*vec2(.8,1.),uv*vec2(.8,1.));
  col+=(hash(gl_FragCoord.xy+fract(T)*97.)-.5)*.016;
  col*=smoothstep(0.,.9,INTRO*1.4);
  gl_FragColor=vec4(col,1.);
}`;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); return null; } return s; };
  const vs = sh(gl.VERTEX_SHADER, VS), fs = sh(gl.FRAGMENT_SHADER, FS);
  if (!vs || !fs) { document.documentElement.classList.add('nogl'); return; }
  const prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(prog)); document.documentElement.classList.add('nogl'); return; }
  gl.useProgram(prog);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = Object.fromEntries(['R', 'T', 'M', 'SPIN', 'INTRO', 'SIDE', 'DIM'].map((n) => [n, gl.getUniformLocation(prog, n)]));

  // resolution: phones start lower; any device that can't keep up steps down
  const mobile = matchMedia('(pointer: coarse)').matches || innerWidth < 700;
  let scale = mobile ? 0.55 : 0.7, needResize = false;
  const resize = () => {
    const d = Math.min(1.5, devicePixelRatio || 1) * scale;
    canvas.width = Math.max(2, Math.round(innerWidth * d)); canvas.height = Math.max(2, Math.round(innerHeight * d));
    gl.viewport(0, 0, canvas.width, canvas.height);
  };
  addEventListener('resize', () => { needResize = true; }); resize();

  // pointer: lean on hover, spin on drag (with a little momentum)
  let mx = 0, my = 0, tmx = 0, tmy = 0, spin = 0, vel = 0, drag = null;
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') { tmx = e.clientX / innerWidth - 0.5; tmy = e.clientY / innerHeight - 0.5; }
    if (drag) { const dx = e.clientX - drag; drag = e.clientX; vel = dx * 0.006; spin += vel; }
  });
  canvas.addEventListener('pointerdown', (e) => { drag = e.clientX; vel = 0; });
  addEventListener('pointerup', () => { drag = null; });
  addEventListener('pointercancel', () => { drag = null; });

  const start = performance.now();
  let last = start, slow = 0, frames = 0;
  const side = () => (LINKS ? (innerWidth > 900 ? 1.6 : 0) : 0);
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const t = (now - start) / 1000;
    if (needResize) { needResize = false; resize(); }
    mx += (tmx - mx) * 0.05; my += (tmy - my) * 0.05;
    if (!drag) { spin += vel; vel *= 0.95; }
    gl.uniform2f(U.R, canvas.width, canvas.height);
    gl.uniform1f(U.T, still ? 4 : t + 4);
    gl.uniform2f(U.M, mx, my);
    gl.uniform1f(U.SPIN, spin);
    gl.uniform1f(U.INTRO, still ? 1 : Math.min(1, 1 - Math.pow(1 - Math.min(1, t / 2.6), 3)));
    gl.uniform1f(U.SIDE, side());
    gl.uniform1f(U.DIM, LINKS ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // adapt: if frames run long for a while, render fewer pixels
    if (t > 1.5 && scale > 0.4) { frames++; if (dt > 0.02) slow++; if (frames >= 40) { if (slow > 16) { scale = Math.max(0.4, scale - 0.1); needResize = true; } frames = slow = 0; } }
    if (!still) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  if (still) setTimeout(() => requestAnimationFrame(frame), 50);
})();
