// GLSL for the colored-pencil look. All scene materials share PENCIL (light -> layered pencil strokes)
// and write two targets: finished pigment colour, and normal/id/line-weight data used to draw outlines.

export const MAX_LIGHTS = 8;

export const UNIFORMS_GLSL = /* glsl */ `
precision highp float; precision highp int; precision highp sampler2D;
uniform vec3 uPaper, uSunDir, uSunCol, uShade, uFogCol, uCamPos;
uniform float uSun, uAmb, uFogNear, uFogFar, uPix, uTime, uBoil, uBoilAmt, uSnow;
uniform sampler2D tHatch, tNoise, tShS, tShD, tHeight;
uniform mat4 mShS, mShD;
uniform vec4 uLP[${MAX_LIGHTS}]; uniform vec4 uLC[${MAX_LIGHTS}];
uniform int uNL;
`;

export const HEIGHT_GLSL = /* glsl */ `
float groundH(vec2 p){ return texture(tHeight, p/320.0+0.5).r; }
`;

export const PENCIL = /* glsl */ `
layout(location=0) out vec4 oCol;
layout(location=1) out vec4 oDat;

vec2 octE(vec3 n){ n/=abs(n.x)+abs(n.y)+abs(n.z); vec2 e=n.xy; if(n.z<0.0) e=(1.0-abs(n.yx))*vec2(n.x>=0.0?1.0:-1.0,n.y>=0.0?1.0:-1.0); return e*0.5+0.5; }

// Strokes keep a constant size on the page: blend between two octaves of the stroke map.
vec4 hatch(vec2 uv, float d){
  float l = log2(max(d,0.6)*uPix*400.0);
  float f = fract(l), s0 = exp2(-floor(l)), s1 = s0*0.5;
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  vec4 a = textureGrad(tHatch, uv*s0, dx*s0, dy*s0);
  vec4 b = textureGrad(tHatch, uv*s1+0.37, dx*s1, dy*s1);
  f = smoothstep(0.2,0.8,f);
  return mix(a,b,f);
}
float shTap(sampler2D t, mat4 m, vec3 p, float bias, float px, float jit){
  vec4 q = m*vec4(p,1.0); vec3 c = q.xyz*0.5+0.5;
  if(c.x<0.002||c.y<0.002||c.x>0.998||c.y>0.998||c.z>1.0) return 1.0;
  float s=0.0; vec2 o = vec2(px,-px);
  c.xy += (texture(tNoise,p.xz*0.35+p.y*0.21).rg-0.5)*px*jit;
  s+=step(c.z-bias,texture(t,c.xy+o.xx).r); s+=step(c.z-bias,texture(t,c.xy+o.xy).r);
  s+=step(c.z-bias,texture(t,c.xy+o.yx).r); s+=step(c.z-bias,texture(t,c.xy+o.yy).r);
  return s*0.25;
}
float shadowAt(vec3 p, vec3 N){
  float k = 1.0-clamp(dot(N,uSunDir),0.0,1.0);
  float a = shTap(tShS,mShS,p+N*(0.10+0.25*k),0.0006,0.00022,3.5);
  float b = shTap(tShD,mShD,p+N*(0.03+0.07*k),0.0006,0.00045,2.0);
  return min(a,b);
}
vec3 shadeOf(vec3 a){ return mix(a*a,a,0.42)*mix(vec3(0.72),uShade*1.22,0.62); }

/** alb: pigment, N: normal, wp: world position, huv: stroke coordinates in metres. */
void pencil(vec3 alb, vec3 N, vec3 wp, vec2 huv, float emis, float ink, float lineW, float id, float selfSh){
  float d = length(wp-uCamPos);
  float ndl = dot(N,uSunDir);
  float sh = shadowAt(wp,N)*selfSh;
  float lit = smoothstep(-0.02,0.42,ndl)*sh;
  float L = uAmb*(0.72+0.28*N.y)+uSun*lit*(0.55+0.45*clamp(ndl,0.0,1.0));
  vec3 lampCol = vec3(0.0); float lamp = 0.0;
  for(int i=0;i<uNL;i++){
    vec3 v = uLP[i].xyz-wp; float q = length(v)/uLP[i].w;
    if(q<1.0){ float a = (1.0-q)*(1.0-q)*(0.45+0.55*max(dot(N,normalize(v)),0.0))*uLC[i].w; lamp+=a; lampCol+=uLC[i].rgb*a; }
  }
  L = clamp(L+lamp,0.0,1.25);
  vec4 h = hatch(huv,d);
  vec3 pig = alb*mix(vec3(1.0),uSunCol,0.75*clamp(lit+0.15,0.0,1.0));
  if(lamp>0.0) pig = mix(pig, alb*0.55+lampCol/max(lamp,0.001)*0.5, clamp(lamp,0.0,0.75));
  pig = mix(pig, alb, emis);
  float t1 = mix(0.99,0.80,clamp(L,0.0,1.0));
  float c1 = smoothstep(h.r-0.16,h.r+0.16,t1*1.06);
  vec3 col = mix(uPaper, pig, 0.12+0.84*c1);
  float t2 = clamp(1.02-L*1.12,0.0,1.0)*(1.0-emis);
  float c2 = smoothstep(h.g-0.11,h.g+0.11,t2*1.05);
  vec3 sc = shadeOf(alb);
  col = mix(col, sc, c2*0.74);
  col = mix(col, sc, t2*t2*0.30);
  float t3 = clamp(0.62-L,0.0,1.0)*1.25*(1.0-emis);
  float c3 = smoothstep(h.b-0.10,h.b+0.10,t3);
  col = mix(col, sc*0.55+uShade*0.04, c3*0.52);
  col = mix(col, sc*0.25+vec3(0.06,0.055,0.08), clamp(ink,0.0,1.0)*(0.55+0.3*h.a));
  col += emis*0.05;
  // the drawing fades out into bare paper with distance
  float fog = smoothstep(uFogNear,uFogFar,d);
  float ff = smoothstep(h.r-0.35,h.r+0.35,fog*1.35-0.18);
  fog = mix(fog,ff,0.45);
  col = mix(col,uFogCol,fog*0.96);
  oCol = vec4(col, 1.0-fog*0.9);
  oDat = vec4(octE(N), id, lineW*(1.0-fog*0.85));
}
vec2 huvOf(vec3 p, vec3 n){ vec3 a=abs(n); return a.y>0.62?p.xz : (a.x>a.z?vec2(p.z,p.y):p.xy); }

float lineTex(float x, float w){ float f = abs(fract(x-0.5)-0.5); return 1.0-smoothstep(w,w+fwidth(x)*1.3+0.002,f); }
float rnd2(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }

/** Hand-drawn surface patterns. Returns line darkness. */
float pattern(int k, vec2 p, float d){
  if(k==0) return 0.0;
  p += (texture(tNoise,p*0.11).rg-0.5)*0.12;
  float r=0.0, cell=0.5;
  if(k==1){ // bricks
    float row=floor(p.y/0.42); vec2 q=vec2(p.x/0.95+mod(row,2.0)*0.5,p.y/0.42);
    r=max(lineTex(q.y,0.03),lineTex(q.x,0.014)); r*=step(0.22,rnd2(floor(q+vec2(0.5,0.5))+7.0)); cell=0.42;
  } else if(k==2){ // roof tiles
    float row=floor(p.y/0.6); float x=p.x/0.62+mod(row,2.0)*0.5; float fx=fract(x)-0.5; float yy=p.y/0.6+0.28*(1.0-4.0*fx*fx)-0.28;
    r=max(lineTex(yy,0.035),lineTex(x+0.5,0.02)*0.7); cell=0.55;
  } else if(k==3){ // planks
    float col=floor(p.x/0.34); r=max(lineTex(p.x/0.34,0.045),lineTex(p.y/2.3+rnd2(vec2(col,3.0)),0.008));
    r=max(r,0.35*lineTex(p.x/0.085+sin(p.y*2.0+col)*0.35,0.05)); cell=0.34;
  } else if(k==4){ // foliage curls
    vec2 c=floor(p/0.62); vec2 f=fract(p/0.62)-0.5; float a=rnd2(c)*6.28; f+=0.18*vec2(cos(a),sin(a));
    float q=length(f); r=(1.0-smoothstep(0.02,0.02+fwidth(q)*1.4,abs(q-0.24)))*step(0.0,sin(atan(f.y,f.x)+a)); cell=0.62;
  } else if(k==5){ // big stone blocks
    float row=floor(p.y/1.05); vec2 q=vec2(p.x/1.7+rnd2(vec2(row,1.0)),p.y/1.05);
    r=max(lineTex(q.y,0.018),lineTex(q.x,0.011)); r=max(r,0.7*step(0.93,rnd2(floor(q)))*lineTex((p.x+p.y)*2.2,0.06)); cell=1.0;
  } else if(k==6){ // riveted metal plates
    vec2 q=p/1.25; r=max(lineTex(q.x,0.013),lineTex(q.y,0.013)); vec2 f=abs(fract(q)-0.5); float rv=length(f-0.40);
    r=max(r,1.0-smoothstep(0.035,0.035+fwidth(q.x)*1.5,rv)); cell=1.1;
  } else if(k==7){ // cobblestones
    vec2 g=p/0.8; vec2 c=floor(g); float m=9.0,m2=9.0; for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 o=c+vec2(i,j); vec2 q=o+0.5+0.62*(vec2(rnd2(o),rnd2(o+31.0))-0.5)-g; float l=dot(q,q); if(l<m){m2=m;m=l;}else if(l<m2)m2=l; }
    float e=sqrt(m2)-sqrt(m); r=1.0-smoothstep(0.03,0.05+fwidth(g.x)*1.2,e); r*=0.8; cell=0.8;
  } else if(k==8){ // flagstones
    vec2 q=p/2.1; float row=floor(q.y); q.x+=mod(row,2.0)*0.37; r=max(lineTex(q.x,0.012),lineTex(q.y,0.012)); r=max(r,0.6*step(0.86,rnd2(floor(q)))*lineTex((p.x*0.8-p.y)*1.4,0.03)); cell=1.6;
  } else if(k==9){ // cracks / strata
    float y=p.y+0.35*sin(p.x*0.5)+0.2*sin(p.x*1.3); r=lineTex(y/1.35+0.2*sin(p.x*0.21),0.012)*step(0.3,texture(tNoise,p*0.05).b); r=max(r,0.7*lineTex(y/0.52,0.02)*step(0.58,texture(tNoise,p*0.045+0.3).b)); cell=1.2;
  } else if(k==10){ // fur, short dashes
    vec2 q=p*vec2(9.0,3.0); vec2 c=floor(q); vec2 f=fract(q)-0.5; r=(1.0-smoothstep(0.08,0.2,abs(f.x+f.y*0.3+0.3*(rnd2(c)-0.5))))*step(0.35,rnd2(c+3.0)); cell=0.3;
  } else if(k==11){ // tangled ink
    vec2 q=p*1.6; float n=texture(tNoise,q*0.06).r*7.0+texture(tNoise,q*0.13+0.4).g*3.0; r=lineTex(n*1.4+q.y*0.3,0.10); r=max(r,lineTex(n*1.1-q.x*0.4+3.0,0.08)); cell=0.6;
  } else if(k==12){ // hieroglyph bands
    vec2 q=p/vec2(0.55,0.75); vec2 c=floor(q); vec2 f=fract(q)-0.5; float h1=rnd2(c), h2=rnd2(c+11.0);
    float g = h1<0.3 ? abs(length(f)-0.24) : h1<0.6 ? min(abs(f.x-0.25*sin(f.y*9.0))+step(0.36,abs(f.y)),abs(f.y)+step(0.3,abs(f.x))) : max(abs(abs(f.x)+abs(f.y)-0.28),0.0);
    r=1.0-smoothstep(0.035,0.05+fwidth(q.x)*1.2,g); r*=step(0.2,h2); r=max(r,lineTex(q.y,0.02)); cell=0.6;
  } else if(k==13){ // glazed window grid
    vec2 f=abs(fract(p/vec2(0.55,0.62))-0.5); r=1.0-smoothstep(0.03,0.05,0.5-max(f.x,f.y)); cell=0.55;
  }
  float px = cell/(d*uPix);
  return r*smoothstep(5.0,16.0,px);
}
`;

// ---------------------------------------------------------------- static world
export const STATIC_VS = /* glsl */ `${UNIFORMS_GLSL}
in vec3 position; in vec3 normal; in vec4 color; in vec4 aEx;
uniform mat4 viewMatrix, projectionMatrix;
out vec3 vW, vN; out vec4 vC; flat out vec4 vE; flat out float vId;
void main(){ vW=position; vN=normal; vC=color; vE=aEx; vId=color.a; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.0); }`;

export const STATIC_FS = /* glsl */ `${UNIFORMS_GLSL}
in vec3 vW, vN; in vec4 vC; flat in vec4 vE; flat in float vId;
${PENCIL}
void main(){
  vec3 N=normalize(vN); float a=vE.w*6.2831853; float c=cos(a), s=sin(a);
  vec3 p=vec3(c*vW.x-s*vW.z,vW.y,s*vW.x+c*vW.z), n=vec3(c*N.x-s*N.z,N.y,s*N.x+c*N.z);
  vec2 huv=huvOf(p,n); int k=int(vE.z*255.0+0.5);
  float d=length(vW-uCamPos);
  if(k==2&&abs(n.y)<0.98){ huv=vec2(abs(n.x)>abs(n.z)?p.z:p.x,p.y*1.35); }
  float ink=pattern(k,huv,d);
  vec3 alb=vC.rgb;
  if(uSnow>0.0&&k!=4){ float sn=smoothstep(0.55,0.8,N.y+0.35*(texture(tNoise,vW.xz*0.07).b-0.5))*uSnow*(1.0-vE.x); alb=mix(alb,vec3(0.90,0.94,0.98),sn); ink*=1.0-sn; }
  pencil(alb,N,vW,huv,vE.x,ink*0.8,vE.y,vId,1.0);
}`;

export const DEPTH_FS = /* glsl */ `precision mediump float; layout(location=0) out vec4 o; void main(){ o=vec4(1.0); }`;
export const STATIC_DEPTH_VS = /* glsl */ `precision highp float; in vec3 position; uniform mat4 viewMatrix, projectionMatrix; void main(){ gl_Position=projectionMatrix*viewMatrix*vec4(position,1.0); }`;

// ---------------------------------------------------------------- terrain
export const TERRAIN_VS = /* glsl */ `${UNIFORMS_GLSL}
in vec3 position; in vec3 normal; uniform mat4 viewMatrix, projectionMatrix; out vec3 vW, vN;
void main(){ vW=position; vN=normal; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.0); }`;
export const TERRAIN_FS = /* glsl */ `${UNIFORMS_GLSL}
in vec3 vW, vN; uniform sampler2D tGround; uniform sampler2D tKind;
${PENCIL}
void main(){
  vec3 N=normalize(vN); vec2 uv=vW.xz/320.0+0.5;
  vec2 wob=(texture(tNoise,vW.xz*0.045).rg-0.5)*0.006;
  vec3 alb=texture(tGround,uv+wob).rgb; float d=length(vW-uCamPos);
  int k=int(texture(tKind,uv+wob*0.6).r*255.0+0.5);
  float n=texture(tNoise,vW.xz*0.021).b; alb*=0.93+0.14*n;
  float ink=pattern(k,vW.xz,d)*0.75;
  vec2 huv=vW.xz;
  if(N.y<0.58){ huv=huvOf(vW,N); ink=max(ink,pattern(9,huv,d)); }
  pencil(alb,N,vW,huv,0.0,ink,0.45,1.0/255.0,1.0);
}`;

// ---------------------------------------------------------------- water
export const WATER_VS = /* glsl */ `${UNIFORMS_GLSL}
in vec3 position; uniform mat4 viewMatrix, projectionMatrix; out vec3 vW;
void main(){ vW=position; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.0); }`;
export const WATER_FS = /* glsl */ `${UNIFORMS_GLSL}
in vec3 vW; uniform vec3 uWater; uniform sampler2D tGround;
${PENCIL}
void main(){
  float t=floor(uTime*6.0)/6.0; vec2 p=vW.xz; float d=length(vW-uCamPos);
  vec2 q=p+(texture(tNoise,p*0.03+t*0.012).rg-0.5)*3.0;
  float w=lineTex(q.y/1.5+0.25*sin(q.x*0.9+t),0.03)*step(0.52,texture(tNoise,vec2(q.x*0.06-t*0.02,floor(q.y/1.5+0.25*sin(q.x*0.9+t)+0.5)*0.13)).b);
  float foam=lineTex(q.x/2.2+0.3*sin(q.y+t*0.7),0.012)*step(0.72,texture(tNoise,p*0.05+t*0.02).b);
  float fade=smoothstep(3.0,12.0,1.5/(d*uPix));
  vec3 alb=mix(uWater,uWater*0.78,smoothstep(0.35,0.7,texture(tNoise,p*0.02+t*0.006).b));
  alb=mix(alb,vec3(0.93,0.96,0.98),clamp(foam,0.0,1.0)*fade);
  pencil(alb,vec3(0.0,1.0,0.0),vW,p*vec2(1.0,1.0),0.0,w*fade*0.7,0.5,3.0/255.0,1.0);
}`;

// ---------------------------------------------------------------- sky
export const SKY_VS = /* glsl */ `${UNIFORMS_GLSL}
in vec3 position; uniform mat4 viewMatrix, projectionMatrix; out vec3 vD;
void main(){ vD=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.0); gl_Position=p.xyww; }`;
export const SKY_FS = /* glsl */ `${UNIFORMS_GLSL}
in vec3 vD; uniform vec3 uSkyTop, uSkyLow, uDeep; uniform float uSkyTone, uAbyss;
layout(location=0) out vec4 oCol; layout(location=1) out vec4 oDat;
void main(){
  vec3 d=normalize(vD); float e=asin(clamp(d.y,-1.0,1.0)); float az=atan(d.x,d.z);
  vec2 uv=vec2(az,e)*2.6/ (uPix*1100.0)*0.62;
  vec2 g0=vec2(dFdx(e),dFdy(e));
  vec2 dx=vec2(dFdx(d.x*sign(d.z)),dFdx(e)), dy=vec2(dFdy(d.x*sign(d.z)),dFdy(e));
  vec4 h=textureLod(tHatch,uv,0.6);
  float n=texture(tNoise,vec2(az*0.45,e*0.8)).b;
  float up=clamp(e/1.1,0.0,1.0);
  vec3 c=mix(uSkyLow,uSkyTop,smoothstep(0.02,0.62,e+0.12*(n-0.5)));
  float tone=uSkyTone*mix(0.35,1.0,smoothstep(0.0,0.7,e+0.25*(n-0.5)));
  float a=smoothstep(h.r-0.2,h.r+0.2,tone);
  vec3 col=mix(uPaper,c,a*0.9+0.08);
  float a2=smoothstep(h.g-0.15,h.g+0.15,(tone-0.62)*1.6); col=mix(col,c*0.72,a2*0.5);
  float pig=a*0.8;
  if(uAbyss>0.0&&e<0.0){
    float m=texture(tNoise,vec2(az*0.8+uTime*0.004,e*2.4)).r*0.5+texture(tNoise,vec2(az*1.9-uTime*0.006,e*4.0)).g*0.5;
    float t=smoothstep(0.0,0.9,-e)*0.9+0.25*(m-0.5); vec3 b=mix(uSkyLow,uDeep,clamp(t,0.0,1.0));
    float q=smoothstep(h.g-0.2,h.g+0.2,0.35+t); col=mix(mix(uPaper,uSkyLow,0.6),b,q*0.95); pig=0.8;
  }
  oCol=vec4(col,pig); oDat=vec4(0.5,0.5,0.0,0.0);
}`;

// ---------------------------------------------------------------- immediate-mode limbs (tapered tubes)
const LIMB_COMMON = /* glsl */ `
in vec4 aRing; in vec4 iA, iB, iC, iCol; in vec4 iP;
uniform mat4 viewMatrix, projectionMatrix; uniform float uMinPx;
float h11(float p){ p=fract(p*0.1031); p*=p+33.33; p*=p+p; return fract(p); }
float n11(float p){ float i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(h11(i),h11(i+1.0),f)*2.0-1.0; }
// Quadratic curve A-C-B with round caps; the wobble is re-rolled for every "boil" frame.
void limb(out vec3 P, out vec3 N, out float along){
  float t=aRing.z; vec3 a=iA.xyz,b=iB.xyz,c=iC.xyz; float u=1.0-t;
  vec3 p=u*u*a+2.0*u*t*c+t*t*b; vec3 T=2.0*u*(c-a)+2.0*t*(b-c);
  float len=length(b-a)+0.0001; T=length(T)<1e-5?vec3(0.0,1.0,0.0):normalize(T);
  vec3 ref=abs(T.y)<0.95?vec3(0.0,1.0,0.0):vec3(1.0,0.0,0.0);
  vec3 X=normalize(cross(ref,T)), Y=cross(T,X);
  float d=length(p-uCamPos);
  float r=mix(iA.w,iB.w,t);
  float sd=iC.w*17.0, bf=uBoil*7.31;
  float w=uBoilAmt*min(0.35*r,0.02+d*uPix*0.35);
  float env=smoothstep(0.0,0.2,t)*smoothstep(1.0,0.8,t);
  p+=(X*n11(sd+t*3.5+bf)+Y*n11(sd+t*3.5+bf+41.0))*w*env;
  r*=1.0+0.13*n11(sd+t*6.0+9.0)+0.05*uBoilAmt*n11(sd+t*5.0+bf);
  float rm=uMinPx*0.5*d*uPix*iP.y; r=max(r,rm);
  vec3 R=X*aRing.x+Y*aRing.y;
  float rad=abs(aRing.w); float ax=sqrt(max(0.0,1.0-rad*rad))*(t<0.5?-1.0:1.0);
  P=p+(R*rad+T*ax)*r; N=normalize(R*rad+T*ax*1.0); along=t*len;
}`;
export const LIMB_VS = /* glsl */ `${UNIFORMS_GLSL}${LIMB_COMMON}
out vec3 vW, vN; out vec2 vU; flat out vec4 vCol; flat out vec4 vP;
void main(){ vec3 P,N; float al; limb(P,N,al); vW=P; vN=N; vU=vec2(atan(aRing.y,aRing.x)*0.12,al)+iC.w; vCol=iCol; vP=iP; gl_Position=projectionMatrix*viewMatrix*vec4(P,1.0); }`;
export const LIMB_DEPTH_VS = /* glsl */ `${UNIFORMS_GLSL}${LIMB_COMMON}
void main(){ vec3 P,N; float al; limb(P,N,al); gl_Position=projectionMatrix*viewMatrix*vec4(P,1.0); }`;
export const LIMB_FS = /* glsl */ `${UNIFORMS_GLSL}
in vec3 vW, vN; in vec2 vU; flat in vec4 vCol; flat in vec4 vP;
${PENCIL}
void main(){ vec3 N=normalize(vN); float d=length(vW-uCamPos);
  if(vP.w>0.0){ float q=texture(tHatch,vU*1.7).b; if(q<vP.w) discard; }
  float ink=vP.z>0.5?pattern(int(vP.z+0.5),vU*vec2(4.0,1.0),d):0.0;
  pencil(vCol.rgb,N,vW,vU.yx*vec2(0.8,1.6),vP.x,ink,1.0,vCol.a,vP.z>10.5?0.86:1.0);
}`;

// ---------------------------------------------------------------- immediate-mode solid shapes
const SHAPE_COMMON = /* glsl */ `
in vec3 position; in vec3 normal; in vec4 iM0, iM1, iM2, iCol, iP;
uniform mat4 viewMatrix, projectionMatrix;
void shape(out vec3 P, out vec3 N, out vec3 L, out vec3 LN){
  vec3 c0=vec3(iM0.x,iM1.x,iM2.x), c1=vec3(iM0.y,iM1.y,iM2.y), c2=vec3(iM0.z,iM1.z,iM2.z);
  vec3 s=vec3(length(c0),length(c1),length(c2))+1e-6;
  L=position*s; LN=normalize(normal/s); 
  P=c0*position.x+c1*position.y+c2*position.z+vec3(iM0.w,iM1.w,iM2.w);
  N=normalize(c0/s*LN.x+c1/s*LN.y+c2/s*LN.z);
}`;
export const SHAPE_VS = /* glsl */ `${UNIFORMS_GLSL}${SHAPE_COMMON}
out vec3 vW, vN, vL, vLN; flat out vec4 vCol, vP;
void main(){ vec3 P,N,L,LN; shape(P,N,L,LN); vW=P; vN=N; vL=L; vLN=LN; vCol=iCol; vP=iP; gl_Position=projectionMatrix*viewMatrix*vec4(P,1.0); }`;
export const SHAPE_DEPTH_VS = /* glsl */ `precision highp float; ${SHAPE_COMMON}
void main(){ vec3 P,N,L,LN; shape(P,N,L,LN); gl_Position=projectionMatrix*viewMatrix*vec4(P,1.0); }`;
export const SHAPE_FS = /* glsl */ `${UNIFORMS_GLSL}
in vec3 vW, vN, vL, vLN; flat in vec4 vCol, vP;
${PENCIL}
void main(){ vec3 N=normalize(vN); vec2 huv=huvOf(vL,normalize(vLN)); float d=length(vW-uCamPos);
  if(vP.w>0.0){ if(texture(tHatch,huv*0.6).b<vP.w) discard; }
  float ink=pattern(int(vP.z+0.5),huv,d); pencil(vCol.rgb,N,vW,huv,vP.x,ink,vP.y,vCol.a,1.0); }`;

// ---------------------------------------------------------------- ribbons: cloth and slash smears
export const RIBBON_VS = /* glsl */ `${UNIFORMS_GLSL}
in vec3 position; in vec4 color; in vec4 aUv; uniform mat4 viewMatrix, projectionMatrix;
out vec3 vW; out vec4 vCol; out vec4 vU;
void main(){ vW=position; vCol=color; vU=aUv; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.0); }`;
export const RIBBON_FS = /* glsl */ `${UNIFORMS_GLSL}
in vec3 vW; in vec4 vCol; in vec4 vU;
${PENCIL}
void main(){
  vec3 N=normalize(cross(dFdx(vW),dFdy(vW))); if(dot(N,uCamPos-vW)<0.0) N=-N;
  if(vU.z<0.5){ // cloth: folded, drawn like the rest of the figure
    float fold=lineTex(vU.x*2.0+0.5,0.04)*0.35+0.6*smoothstep(0.90,0.99,abs(vU.x*2.0-1.0));
    pencil(vCol.rgb,N,vW,vU.yx*vec2(1.0,0.6),0.0,fold,0.95,vCol.a,1.0);
  } else { // smear: bare strokes that thin out toward the tail (vU.w = remaining strength)
    float s=vU.w; vec2 q=vec2(vU.y*0.22,vU.x*0.9+vCol.a*3.0);
    float st=texture(tHatch,vec2(q.x+q.y*0.86,q.y*1.0)).r; float band=texture(tNoise,vec2(vU.y*0.02+vCol.a*7.0,vU.x*1.3)).b;
    float edge=smoothstep(0.0,0.07,vU.x)*smoothstep(1.0,0.9,vU.x);
    float t=s*(0.35+0.9*band)*mix(1.35,0.75,edge);
    if(t<st*0.9+0.08) discard;
    vec3 c=mix(vCol.rgb,vCol.rgb*0.42,smoothstep(0.86,0.98,vU.x)*0.9+0.35*step(0.72,band));
    oCol=vec4(mix(uPaper,c,0.94),1.0); oDat=vec4(octE(vec3(0.0,1.0,0.0)),0.0,0.0);
  }
}`;
export const RIBBON_DEPTH_VS = /* glsl */ `precision highp float; in vec3 position; in vec4 aUv; out float vZ; uniform mat4 viewMatrix, projectionMatrix; void main(){ vZ=aUv.z; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.0); }`;
export const RIBBON_DEPTH_FS = /* glsl */ `precision mediump float; in float vZ; layout(location=0) out vec4 o; void main(){ if(vZ>0.5) discard; o=vec4(1.0); }`;

// ---------------------------------------------------------------- doodle sprites
export const SPRITE_VS = /* glsl */ `${UNIFORMS_GLSL}
in vec2 position; in vec4 iPos; in vec4 iSz; in vec4 iInk; in vec4 iFill; // iPos.w rot, iSz: w,h,cell,mode  iInk.a dissolve iFill.a hasFill
uniform mat4 viewMatrix, projectionMatrix; out vec2 vUv; flat out vec4 vI, vF; out vec3 vW; flat out float vFar;
void main(){
  float cell=iSz.z*3.0+mod(uBoil+floor(iPos.x*3.0),3.0);
  vec2 q=position; vUv=(vec2(mod(cell,8.0),floor(cell/8.0))+vec2(q.x+0.5,0.5-q.y)*0.985+0.0075)/8.0;
  float c=cos(iPos.w), s=sin(iPos.w); vec2 o=vec2(c*q.x-s*q.y,s*q.x+c*q.y)*iSz.xy;
  vec3 R=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), U=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
  vec3 C=iPos.xyz; vFar=0.0;
  if(iSz.w>0.5&&iSz.w<1.5){ U=vec3(0.0,1.0,0.0); R=normalize(vec3(R.x,0.0,R.z)); } // upright
  if(iSz.w>1.5&&iSz.w<2.5){ R=vec3(1.0,0.0,0.0); U=vec3(0.0,0.0,-1.0); } // flat
  if(iSz.w>2.5){ C+=uCamPos; vFar=1.0; } // sky
  vec3 P=C+R*o.x+U*o.y; vW=P; vI=iInk; vF=iFill; gl_Position=projectionMatrix*viewMatrix*vec4(P,1.0);
  if(vFar>0.5) gl_Position.z=gl_Position.w*0.99999;
}`;
export const SPRITE_FS = /* glsl */ `${UNIFORMS_GLSL}
in vec2 vUv; flat in vec4 vI, vF; in vec3 vW; flat in float vFar; uniform sampler2D tAtlas;
layout(location=0) out vec4 oCol; layout(location=1) out vec4 oDat;
void main(){
  vec4 t=texture(tAtlas,vUv); float ink=smoothstep(0.35,0.65,t.r), fill=t.g*step(0.5,vF.a);
  if(max(ink,step(0.5,fill))<0.5||t.b<vI.a*1.02-0.01) discard;
  float h=texture(tHatch,gl_FragCoord.xy/420.0).r; vec3 f=mix(uPaper,vF.rgb,smoothstep(h-0.2,h+0.2,0.72)*0.9);
  vec3 c=mix(f,vI.rgb,ink); float d=length(vW-uCamPos);
  float fog=vFar>0.5?0.0:smoothstep(uFogNear,uFogFar,d); c=mix(c,uFogCol,fog*0.95);
  oCol=vec4(c,1.0-fog); oDat=vec4(0.5,1.0,0.0,0.0);
}`;

// ---------------------------------------------------------------- ground decals
export const DECAL_VS = /* glsl */ `${UNIFORMS_GLSL}${HEIGHT_GLSL}
in vec2 position; in vec4 iPos; in vec4 iSh; in vec4 iCol; // iPos: x,z,yaw,lift  iSh: sx,sz,kind,progress  iCol.a fade
uniform mat4 viewMatrix, projectionMatrix; out vec2 vP; flat out vec4 vS, vC; out vec3 vW;
void main(){ float c=cos(iPos.z), s=sin(iPos.z); vec2 q=position*iSh.xy*1.04; vec2 w=iPos.xy+vec2(c*q.x+s*q.y,-s*q.x+c*q.y);
  vP=q; vS=iSh; vC=iCol; vec3 P=vec3(w.x,groundH(w)+0.045+iPos.w,w.y); vW=P; vec3 dir=normalize(uCamPos-P); P+=dir*min(0.10,length(uCamPos-P)*0.004); gl_Position=projectionMatrix*viewMatrix*vec4(P,1.0); }`;
export const DECAL_FS = /* glsl */ `${UNIFORMS_GLSL}
in vec2 vP; flat in vec4 vS, vC; in vec3 vW;
layout(location=0) out vec4 oCol; layout(location=1) out vec4 oDat;
void main(){
  int k=int(vS.z+0.5); vec2 h=vS.xy*0.5; float pr=vS.w; vec2 p=vP;
  vec2 wob=(texture(tNoise,vW.xz*0.13+uBoil*0.137).rg-0.5)*0.12*(0.4+uBoilAmt*0.6); p+=wob*min(1.0,min(h.x,h.y)*0.35);
  float d; float inner=1.0; // signed distance to border, metres
  if(k==0||k==4||k==5||k==6||k==7){ d=(length(p/h)-1.0)*min(h.x,h.y); inner=length(p/h)/max(pr,0.001); }
  else if(k==1||k==8){ vec2 q=abs(p)-h; d=max(q.x,q.y); inner=((p.y+h.y)/(2.0*h.y))/max(pr,0.001); }
  else if(k==2||k==3){ float r=length(p); float a=abs(atan(p.x,p.y)); float ha=k==2?0.6:1.05; d=max(r-h.y,(a-ha)*min(r,3.0)); if(r<0.3) d=max(d,0.02); inner=(r/h.y)/max(pr,0.001); }
  float px=length(vW-uCamPos)*uPix; float lw=max(0.045,px*1.6);
  float grain=texture(tHatch,vW.xz*0.5).a;
  float ln=0.0;
  if(k==4){ // ring under the feet
    float a=atan(p.y,p.x); float w=0.05+0.02*sin(a*3.0+uBoil*2.0); w=max(w,px*1.7);
    ln=step(abs(d+0.08),w)*step(0.10,grain+0.2)+step(abs(d+0.2+0.03*sin(a*2.0+uBoil)),w*0.45)*step(0.3,grain);
    if(pr>0.0){ ln=max(ln,step(abs(d+0.32),w*0.8)*step(0.0,sin(a*6.0+uTime*3.0))); }
  } else if(k==5){ // ink pool
    float n=texture(tNoise,vW.xz*0.09+vS.x).b; float e=d+n*0.9*min(1.0,h.x*0.3); if(e>0.0) discard; float s=texture(tHatch,vW.xz*0.22).g;
    vec3 c=mix(vC.rgb,vec3(0.42,0.40,0.55),step(0.88,s)*0.8*step(e,-0.25)); if(texture(tHatch,vW.xz*0.3).b<vC.a) discard; oCol=vec4(c,1.0); oDat=vec4(0.5,1.0,2.0/255.0,0.6); return;
  } else if(k==6){ // footprint
    if(d>0.0||grain<0.25+vC.a) discard; oCol=vec4(vC.rgb,1.0); oDat=vec4(0.5,1.0,1.0/255.0,0.1); return;
  } else if(k==7){ // soft scorch: scribbled hatching that thins out
    float s=texture(tHatch,vW.xz*0.28).b; float t=smoothstep(0.0,-0.75*h.x,d)*0.85-vC.a; if(s>t) discard; oCol=vec4(vC.rgb,1.0); oDat=vec4(0.5,1.0,1.0/255.0,0.1); return;
  } else {
    ln=step(abs(d+lw),lw); ln*=step(0.08,grain);
    if(k==8){ vec2 q=vec2(p.x,p.y); ln=max(ln,step(abs(fract((q.y-abs(q.x)*0.9)/1.6)-0.5),0.13)*step(d,-0.12)*0.99); }
    float s=texture(tHatch,vW.xz*0.30).b, s2=texture(tHatch,vW.xz*0.30+0.3).g;
    float t=pr>0.0?(inner<1.0?0.58:0.20):0.24; ln=max(ln,step(s,t)*step(d,-lw)); if(pr>0.0&&inner<1.0) ln=max(ln,step(s2,0.30)*step(d,-lw));
    if(pr>0.0&&abs(inner-1.0)<0.03) ln=step(d,-lw);
  }
  if(d>0.0||ln<0.5||texture(tHatch,vW.xz*0.4).g<vC.a) discard;
  oCol=vec4(vC.rgb,1.0); oDat=vec4(0.5,1.0,1.0/255.0,0.0);
}`;

// ---------------------------------------------------------------- grass
export const GRASS_VS = /* glsl */ `${UNIFORMS_GLSL}
in vec3 position; in vec4 iPos; in vec4 iCol; // iPos xyz + scale, iCol rgb + yaw
uniform mat4 viewMatrix, projectionMatrix; uniform vec4 uPush[6]; uniform float uFade; out vec3 vW; flat out vec4 vC; out float vH;
void main(){
  float a=iCol.a*6.2831; float c=cos(a), s=sin(a); vec3 p=position; vH=p.y; p*=iPos.w; p=vec3(c*p.x+s*p.z,p.y,-s*p.x+c*p.z);
  float d=length(iPos.xyz-uCamPos); float k=1.0-smoothstep(uFade*0.7,uFade,d); p*=k;
  float t=floor(uTime*8.0)/8.0; float sway=sin(t*1.7+iPos.x*0.35+iPos.z*0.27)*0.10+sin(t*3.1+iPos.x)*0.04; p.x+=sway*vH*vH*iPos.w; 
  vec3 w=iPos.xyz+p;
  for(int i=0;i<6;i++){ vec2 q=w.xz-uPush[i].xy; float r=uPush[i].w; if(r>0.0){ float l=length(q); if(l<r){ float f=(1.0-l/r)*vH*iPos.w*0.55; w.xz+=q/max(l,0.05)*f; w.y-=f*0.35; } } }
  vW=w; vC=iCol; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.0);
}`;
export const GRASS_FS = /* glsl */ `${UNIFORMS_GLSL}
in vec3 vW; flat in vec4 vC; in float vH; uniform float uTall;
${PENCIL}
void main(){ vec3 a=vC.rgb*mix(0.66,1.16,clamp(vH*(uTall>0.5?0.75:2.0),0.0,1.0)); pencil(a,normalize(vec3(0.15,1.0,0.1)),vW,vW.xy+vW.zz,0.0,0.0,uTall*0.13,(uTall>0.5?4.0:1.0)/255.0,1.0); }`;

// ---------------------------------------------------------------- page compositing: outlines, grain, grid, ragged border
export const SCREEN_VS = /* glsl */ `precision highp float; in vec3 position; out vec2 vUv; void main(){ vUv=position.xy*0.5+0.5; gl_Position=vec4(position.xy,0.0,1.0); }`;
export const COMPOSITE_FS = /* glsl */ `precision highp float; precision highp sampler2D;
in vec2 vUv; layout(location=0) out vec4 o;
uniform sampler2D tCol, tDat, tDepth, tHatch, tNoise; uniform vec2 uRes; uniform vec3 uPaper, uLine; uniform float uNear, uFar, uBoil, uBoilAmt, uS, uEdge, uGrid, uFlash, uLineFar;
float inv(vec2 u){ return (uFar-texture(tDepth,u).r*(uFar-uNear))/(uNear*uFar); }
vec3 octD(vec2 e){ e=e*2.0-1.0; vec3 n=vec3(e,1.0-abs(e.x)-abs(e.y)); float t=max(-n.z,0.0); n.x+=n.x>=0.0?-t:t; n.y+=n.y>=0.0?-t:t; return normalize(n); }
// Outline strength around a pixel. Raw 1/z is linear across flat surfaces, so only real edges survive the second difference.
float edges(vec2 u, float r, out float z){
  vec2 px=r/uRes; vec2 a=vec2(px.x,px.y)*0.7071, b=vec2(-px.x,px.y)*0.7071;
  float c=inv(u), i1=inv(u+a), i2=inv(u-a), i3=inv(u+b), i4=inv(u-b);
  vec4 d0=texture(tDat,u), d1=texture(tDat,u+a), d2=texture(tDat,u-a), d3=texture(tDat,u+b), d4=texture(tDat,u-b);
  float m=max(c,max(max(i1,i2),max(i3,i4))); z=m;
  float w=d0.w, bz=c; if(i1>bz*1.01){bz=i1;w=d1.w;} if(i2>bz*1.01){bz=i2;w=d2.w;} if(i3>bz*1.01){bz=i3;w=d3.w;} if(i4>bz*1.01){bz=i4;w=d4.w;}
  float lap=(abs(i1+i2-2.0*c)+abs(i3+i4-2.0*c))/m; float e=smoothstep(0.02,0.07,lap);
  vec4 ids=abs(vec4(d1.z,d2.z,d3.z,d4.z)-d0.z); float id=step(0.5/255.0,max(max(ids.x,ids.y),max(ids.z,ids.w)));
  vec3 n0=octD(d0.xy); float nd=min(min(dot(n0,octD(d1.xy)),dot(n0,octD(d2.xy))),min(dot(n0,octD(d3.xy)),dot(n0,octD(d4.xy))));
  float ne=smoothstep(0.75,0.35,nd)*step(0.001,d0.w)*0.75;
  return max(max(e,id*0.9),ne)*smoothstep(0.0,0.45,w)*(0.45+0.55*w);
}
void main(){
  vec2 u=vUv, P=vUv*uRes/uS; // P: virtual page pixels at 1080p
  vec4 n1=texture(tNoise,P/760.0+uBoil*vec2(0.137,0.291)), n0=texture(tNoise,P/900.0);
  vec4 n2=texture(tNoise,P/420.0+uBoil*vec2(0.311,0.173)+0.5);
  vec2 px=uS/uRes;
  vec2 w1=((n0.rg-0.5)*5.0+(n1.rg-0.5)*2.4*uBoilAmt)*px, w2=((n0.gr-0.5)*8.0+(n2.rg-0.5)*4.0*uBoilAmt)*px;
  float grain=texture(tNoise,P/256.0).a, tooth=texture(tHatch,P/512.0).a;
  vec4 col=texture(tCol,u);
  float z1,z2; float e1=edges(u+w1,1.15*uS,z1), e2=edges(u+w2,0.85*uS,z2);
  float dist=1.0/max(z1,1e-5); float far=mix(1.0,uLineFar,smoothstep(25.0,170.0,dist));
  float press=0.62+0.55*texture(tNoise,P/190.0+0.21).b;
  float line=clamp(e1*press*1.12+e2*0.42*texture(tNoise,P/120.0).b*1.7,0.0,1.0)*far;
  line*=smoothstep(tooth*0.55-0.25,tooth*0.55+0.12,line);
  // light halo keeps figures readable on busy backgrounds
  vec4 dc=texture(tDat,u); float halo=0.0;
  if(dc.w<0.9){ float c=inv(u); for(int i=0;i<6;i++){ float a=float(i)*1.0472+0.3; vec2 q=u+w1+vec2(cos(a),sin(a))*4.2*px; if(texture(tDat,q).w>0.97&&inv(q)>c*1.04) halo+=0.22; } }
  vec3 paper=uPaper*(0.972+0.05*grain);
  vec3 c=mix(col.rgb,uPaper,min(halo,0.7));
  float pig=clamp(col.a,0.0,1.0);
  c=mix(c,uPaper,smoothstep(0.80,1.0,tooth)*0.30*pig); // unfilled paper tooth
  c*=0.965+0.07*grain;
  vec3 lc=mix(uLine,texture(tCol,u+w1).rgb*0.30,0.30);
  c=mix(c,lc,line*0.93);
  // ragged page border: the drawing stops in loose strokes
  vec2 q=min(P,uRes/uS-P); float ed=min(q.x,q.y);
  vec4 hb=texture(tHatch,P/vec2(430.0,430.0)); vec4 hc=texture(tHatch,P/vec2(620.0,620.0)+0.3);
  float reach=uEdge*(34.0+58.0*texture(tNoise,P/900.0+0.4).b);
  float st=clamp((ed-uEdge*8.0)/max(reach,0.001),0.0,1.4);
  float mask=smoothstep(-0.07,0.07,st-min(hb.r,hc.b)*0.98-0.02); if(uEdge<0.01) mask=1.0;
  c=mix(paper,c,mask); pig*=mask; line*=mask;
  // squared paper
  vec2 g=P+(n0.rg-0.5)*2.2; vec2 gd=abs(fract(g/30.0-0.5)-0.5)*30.0; float gl=1.0-smoothstep(0.35,1.15,min(gd.x,gd.y));
  float ga=gl*uGrid*(0.42-0.33*pig)*(1.0-line)*(0.7+0.5*grain);
  c=mix(c,vec3(0.50,0.66,0.84),ga);
  c=mix(c,uPaper,uFlash);
  o=vec4(c,1.0);
}`;

/** Edge-smoothing upscale (compact FXAA) from the adaptive-resolution page to the canvas. */
export const FXAA_FS = /* glsl */ `precision highp float; in vec2 vUv; layout(location=0) out vec4 o; uniform sampler2D tCol; uniform vec2 uRes; uniform float uSat;
float l(vec3 c){ return dot(c,vec3(0.299,0.587,0.114)); }
void main(){ vec2 p=1.0/uRes; vec3 m=texture(tCol,vUv).rgb; float M=l(m);
  float a=l(texture(tCol,vUv+vec2(-1,-1)*p).rgb), b=l(texture(tCol,vUv+vec2(1,-1)*p).rgb), c=l(texture(tCol,vUv+vec2(-1,1)*p).rgb), d=l(texture(tCol,vUv+vec2(1,1)*p).rgb);
  float mn=min(M,min(min(a,b),min(c,d))), mx=max(M,max(max(a,b),max(c,d)));
  vec2 dir=vec2(-((a+b)-(c+d)),(a+c)-(b+d)); float rc=max((a+b+c+d)*0.03125,1.0/128.0); float k=1.0/(min(abs(dir.x),abs(dir.y))+rc); dir=clamp(dir*k,-6.0,6.0)*p;
  vec3 A=0.5*(texture(tCol,vUv+dir*(1.0/3.0-0.5)).rgb+texture(tCol,vUv+dir*(2.0/3.0-0.5)).rgb);
  vec3 B=A*0.5+0.25*(texture(tCol,vUv-dir*0.5).rgb+texture(tCol,vUv+dir*0.5).rgb); float lb=l(B);
  vec3 r=(lb<mn||lb>mx)?A:B; float g=l(r); r=mix(vec3(g),r,uSat); o=vec4(r,1.0); }`;
