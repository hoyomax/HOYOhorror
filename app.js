import*as qe from"./lib/three.module.min.js";import*as te from"./lib/three.module.min.js";var er=`precision highp float;
precision highp int;
uniform sampler2D source;
uniform sampler2D grains;
uniform int preset;
uniform vec4 eyeRect;
uniform ivec3 grid;
uniform sampler2D plate;
uniform vec4 rightEye;
uniform vec2 phase;
#ifdef DEPTH_PASS
uniform highp sampler2D layerDepth;
#endif
// Stops at the corners, grain std in 8-bit display codes, luma steps, pixel pitch.
uniform vec4 settings;
out vec4 pixel;

float luma(vec3 c) { return dot(c,vec3(.2126,.7152,.0722)); }
float bayer(ivec2 p) {
    // Recursively expanded [0 2; 3 1]. The 64 thresholds are centred in their bins.
    int index=0;
    for(int bit=0;bit<3;bit++){
        int x=(p.x>>bit)&1, y=(p.y>>bit)&1;
        index=(index<<2)|((x^y)<<1)|y;
    }
    return (float(index)+.5)/64.;
}
vec3 vignette(vec3 x,vec2 uv,float stops){
    // Elliptical optical falloff evaluated in stops, with a protected centre.
    vec2 pt=uv*2.-1.;
    float r=clamp(dot(pt*pt,vec2(.544,.456)),0.,1.);
    float edge=smoothstep(.035,1.036,pow(r,.837));
    float exposure=exp2(-stops*edge/2.22);
    // Modest toe prevents very dark cloud detail from clipping at the corners.
    return x*mix(1.,exposure,.775+.225*smoothstep(.005,.155,luma(x)));
}
float textureNoise(vec2 p) {
    // A common seed across the three presets and both eyes. Correlated silver
    // clusters, a fine grain layer and a very low-amplitude broad component.
    p+=phase;
    vec3 fine=texture(grains,p/512.).rgb;
    vec3 cluster=texture(grains,(p+vec2(272.7,109.0))/975.5).rgb;
    vec3 cloud=texture(grains,(p+vec2(657.6,73.84))/1710.5).rgb;
    return (fine.r-.5)*4.879+(cluster.g-.5)*4.539+(cloud.b-.5)*1.081;
}
#ifdef GRAIN_OVERLAY
// The optional balanced print stays on the compositor's own render target.
// OneMinusDstColor / OneMinusSrcAlpha give a positive exposure contribution
// on brighter grain and a density term on darker grain. The destination
// never leaves tile memory for a scene-sized copy, including in stereo.
void main(){
    ivec2 p=ivec2(gl_FragCoord.xy)-ivec2(eyeRect.xy);
    vec2 uv=(vec2(p)+.5)/eyeRect.zw;
    float exposure=vignette(vec3(1.),uv,settings.x).r;
    float t=bayer(ivec2(p.x,int(eyeRect.w)-1-p.y));
    float fluctuation=(textureNoise(vec2(p)+.5)*settings.y/255.+(t-.5)*1.38/settings.z)*1.54;
    pixel=vec4(vec3(max(0.,fluctuation)),1.-exposure*(1.-max(-fluctuation,0.)));
}
#else
vec3 emulsion(ivec2 p,vec2 size,vec3 color){
    vec2 uv=(vec2(p)+.5)/size;
    vec3 c=vignette(color,uv,settings.x);
    float y=luma(c);
    float gate=.125+.875*pow(max(.0,4.*y*(1.-y)),.645);
    float noise=textureNoise(vec2(p)+.5)*gate*settings.y/255.;
    // Quantise the luma axis only. Red indicator lamps must not sprout green
    // checkerboards, and the Bayer threshold should have zero DC bias.
    float t=bayer(ivec2(p.x,int(size.y)-1-p.y));
    float q=floor(y*settings.z+t)/settings.z;
    float hold=smoothstep(.008,.078,y)*(1.-smoothstep(.907,.999,y));
    return clamp(c+noise+hold*(q-y),.0,1.);
}

void main(){
    ivec2 src=ivec2(gl_FragCoord.xy),p=src-ivec2(eyeRect.xy);
    vec3 ink;
    if(preset==4){
       ivec2 cell=p/grid.x;
       if(grid.z==2&&all(equal(eyeRect.xy,rightEye.xy)))cell.x+=grid.y;
       ink=texelFetch(plate,cell,0).rgb;
    }else{
       vec3 raw=texelFetch(source,src,0).rgb;
       ink=preset==0?raw:emulsion(p,eyeRect.zw,raw);
    }
    pixel=vec4(ink,1.);
    #ifdef DEPTH_PASS
    gl_FragDepth=texelFetch(layerDepth,src,0).r;
    #endif
}
#endif
`,tr=`
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D source,layerDepth;
uniform vec4 leftEye,rightEye,lens,settings;
uniform ivec3 grid;
out vec4 pixel;
vec4 eyeRect;
float luma(vec3 c) { return dot(c,vec3(.2126,.7152,.0722)); }
float bayer(ivec2 p) {
    // Recursively expanded [0 2; 3 1]. The 64 thresholds are centred in their bins.
    int index=0;
    for(int bit=0;bit<3;bit++){
        int x=(p.x>>bit)&1, y=(p.y>>bit)&1;
        index=(index<<2)|((x^y)<<1)|y;
    }
    return (float(index)+.5)/64.;
}
vec3 vignette(vec3 x,vec2 uv,float stops){
    // Elliptical optical falloff evaluated in stops, with a protected centre.
    vec2 pt=uv*2.-1.;
    float r=clamp(dot(pt*pt,vec2(.544,.456)),0.,1.);
    float edge=smoothstep(.035,1.036,pow(r,.837));
    float exposure=exp2(-stops*edge/2.22);
    // Modest toe prevents very dark cloud detail from clipping at the corners.
    return x*mix(1.,exposure,.775+.225*smoothstep(.005,.155,luma(x)));
}
vec2 coord(vec2 xy) {
    return (eyeRect.xy+clamp(xy,vec2(.5),eyeRect.zw-.5))/vec2(textureSize(source,0));
}
float diopters(vec2 xy){
    float z=textureLod(layerDepth,coord(xy),0.).r;
    return mix(1./lens.x,1./lens.y,z);
}
// Reject foreground samples bleeding across the far silhouette. The ring
// radius is in virtual pixels and uses perspective depth, not screen height.
vec3 blockSample(ivec2 cell,int pitch,ivec2 size){
    vec3 sum=vec3(0.),darkest=vec3(1.),emitter=vec3(0.);
    float redLead=0.;
    for(int y=0;y<3;y++)for(int x=0;x<3;x++){
        vec2 local=(vec2(x,y)+.5)/3.;
        vec2 xy=clamp((vec2(cell)+local)*float(pitch),vec2(.5),vec2(size)-.5);
        vec2 uv=(eyeRect.xy+xy)/vec2(textureSize(source,0));
        vec3 c=textureLod(source,uv,0.).rgb;
        sum+=c;
        if(luma(c)<luma(darkest))darkest=c;
        float lead=c.r-max(c.g,c.b);
        if(lead>redLead){redLead=lead;emitter=c;}
    }
    vec3 avg=sum/9.;
    float line=smoothstep(.095,.45,luma(avg)-luma(darkest));
    vec3 c=mix(avg,darkest,.347*line);
    return mix(c,emitter,.682*smoothstep(.25,.5,redLead));
}
vec3 develop(ivec2 cell,int pitch,ivec2 size){
    vec2 px=(vec2(cell)+.5)*float(pitch);
    vec2 radial=px/vec2(size)*2.-1.;
    float edge=smoothstep(.18,1.16,length(radial));
    float invD=diopters(px),focus=lens.z;
    float radius=min(2.48,max(0.,abs(invD*focus-1.)-.152)*2.36);
    radius*=mix(.578,1.0,edge)*lens.w;
    vec2 shift=radial*float(pitch)*edge*1.27*lens.w;
    vec3 base=blockSample(cell,pitch,size);
    vec3 sum=vec3(0.);float count=0.;
    vec2 rotor=vec2(1.,0.);
    float aperture=sqrt(radius*radius+.148);
    for(int i=0;i<13;i++){
       vec2 offset=rotor*sqrt((float(i)+.5)/13.)*aperture*float(pitch);
       rotor=mat2(-.737369,.67549,-.67549,-.737369)*rotor;
       vec2 sampleP=px+offset;
       float nearer=(diopters(sampleP)-invD)*focus;
       float k=1.-.959*smoothstep(.16,1.276,nearer);
       vec3 rgb=textureLod(source,coord(sampleP),0.).rgb;
       if(edge>.006){
          rgb.r=textureLod(source,coord(sampleP+shift),0.).r;
          rgb.b=textureLod(source,coord(sampleP-shift),0.).b;
       }
       sum+=rgb*k;count+=k;
    }
    float amount=max(.872*edge,smoothstep(.08,1.23,radius));
    float preserve=smoothstep(.25,.5,base.r-max(base.g,base.b));
    return mix(base,sum/max(.0001,count),amount*(1.-.756*preserve));
}
vec3 art(ivec2 cell,int pitch,ivec2 size){
    vec2 uv=(vec2(cell)+.5)*float(pitch)/vec2(size);
    vec3 c=develop(cell,pitch,size);
    c=vignette(c,uv,settings.x);
    float y=luma(c);
    vec3 hue=c-y;
    float cold=1.-smoothstep(.105,.48,y);
    // Retain the original warm / cool separation. Group shades into ramps
    // so that bright sky, shadows and rust do not share a muddy palette.
    vec3 tint=mix(vec3(.014,.008,-.006),vec3(-.009,.001,.017),cold);
    float signal=smoothstep(.156,.39,c.r-max(c.g,c.b));
    float t=bayer(ivec2(cell.x,size.y/pitch-1-cell.y));
    float packedY=clamp((y-.29)*1.085+.304,.0,1.);
    float l=floor(sqrt(packedY)*settings.z+mix(.5,t,.83))/settings.z;
    float shade=l*l;
    vec3 chroma=floor((hue*(1.29-.283*signal)+tint)*24.+.5)/24.;
    vec3 outColor=vec3(shade)+chroma-luma(chroma);
    return max(vec3(.039,.051,.075),min(vec3(.973,.956,.896),outColor));
}

void main(){
   ivec2 cell=ivec2(gl_FragCoord.xy);
   bool other=cell.x>=grid.y;
   eyeRect=other?rightEye:leftEye;
   if(other)cell.x-=grid.y;
   pixel=vec4(art(cell,grid.x,ivec2(eyeRect.zw)),1.);
}
`;var Ut=[{id:"0",name:"\u539F\u59CB\u753B\u9762",f:"Original",v:[0,0,255,1]},{id:"A",name:"\u8F7B\u5EA6\u80F6\u7247",f:"A-Fine",v:[.59,2.25,112,1]},{id:"B",name:"\u4E2D\u5EA6\u80F6\u7247",f:"B-Film",v:[1.33,5.4,44,1]},{id:"C",name:"\u91CD\u5EA6\u80F6\u7247",f:"C-Coarse",v:[2.58,10.2,17,1]},{id:"D",name:"\u50CF\u7D20\u7740\u8272",f:"D-Pixel",v:[2.32,0,17,6]}];function oi(){let e=2704605586;function t(){return e^=e<<13,e^=e>>>17,e^=e<<5,(e>>>0)/4294967296}let o=new Uint8Array(512*512*4);for(let l=0;l<o.length;l+=4){for(let r=0;r<3;r++)o[l+r]=Math.round((t()+t()+t()+t())*63.75);o[l+3]=255}let a=new te.DataTexture(o,512,512,te.RGBAFormat);return a.wrapS=a.wrapT=te.RepeatWrapping,a.minFilter=a.magFilter=te.LinearFilter,a.needsUpdate=!0,a}function or(e,t){let o={plate:{value:null},grid:{value:new te.Vector3},lens:{value:new te.Vector4},leftEye:{value:new te.Vector4},rightEye:{value:new te.Vector4},source:{value:null},layerDepth:{value:null},grains:{value:null},eyeRect:{value:new te.Vector4},phase:{value:new te.Vector2},preset:{value:0},settings:{value:new te.Vector4}},a=new te.Scene,l=t.clone(!1),r=new te.Vector2,i=new te.BufferGeometry;i.setAttribute("position",new te.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));function m(D){return new te.RawShaderMaterial({uniforms:o,glslVersion:te.GLSL3,defines:D?{DEPTH_PASS:1}:{},vertexShader:"precision highp float; in vec3 position; void main(){gl_Position=vec4(position,1.0);}",fragmentShader:er,depthTest:D,depthWrite:D,depthFunc:te.AlwaysDepth,transparent:!1,blending:te.NoBlending,toneMapped:!1})}let B=m(!1),n=m(!0),f=new URLSearchParams(location.search),c=/PICO|Oculus|Quest|Wolvic|Vive|XRBrowser|Headset|Android|Mobile/i.test(navigator.userAgent)||matchMedia("(pointer:coarse)").matches,p=!f.has("exactFilm")&&(c||f.has("balanced")),s=e.extensions.has("WEBGL_multisampled_render_to_texture"),x=m(!1);x.defines.GRAIN_OVERLAY=1,x.transparent=!0,x.blending=te.CustomBlending,x.blendSrc=te.OneMinusDstColorFactor,x.blendDst=te.OneMinusSrcAlphaFactor,x.blendSrcAlpha=te.OneFactor,x.blendDstAlpha=te.OneMinusSrcAlphaFactor;let g=new te.Mesh(i,x);g.renderOrder=t.renderOrder-1,g.frustumCulled=!1,g.visible=!1,g.name="Balanced film A";let v=new te.Mesh(i,B);v.name="Print \u2022 final colour",v.frustumCulled=!1,l.frustumCulled=!1,l.visible=!1,a.add(v,l);let w=new te.Scene,d=new te.Camera,h=m(!1);h.fragmentShader=tr;let A=new te.Mesh(i,h);A.frustumCulled=!1,w.add(A);let b=null,z=null,Q=null,y=!1,u=0,C=0;v.onBeforeRender=g.onBeforeRender=function(D,M,F){let R=o.eyeRect.value;F.viewport?R.copy(F.viewport):R.set(0,0,r.x,r.y),this.material.uniformsNeedUpdate=!0};function E(){Q&&(Q.dispose(),Q=null,o.plate.value=null),z&&(z.dispose(),z=null),b&&(b.dispose(),b=null),o.source.value=null,o.layerDepth.value=null,y=!1}function P(){E(),C=0,o.grains.value?.dispose(),o.grains.value=null}function L(D){D!==4&&(o.plate.value=null),D!==0&&D!==4&&!o.grains.value&&(o.grains.value=oi()),o.settings.value.fromArray(Ut[D].v),o.preset.value=p&&D===1?0:D,o.phase.value.set(u*149&511,u*277&511)}function k(D,M,F,R){L(M),v.material=F?n:B;let U=e.xr.cameraAutoUpdate,G=e.autoClear,N=e.info.render,q=N.calls,H=N.triangles,j=N.lines,K=N.points;try{R&&(e.xr.cameraAutoUpdate=!1),e.autoClear=!1,e.render(a,D)}finally{e.autoClear=G,R&&(e.xr.cameraAutoUpdate=U),e.info.autoReset&&(N.calls+=q,N.triangles+=H,N.lines+=j,N.points+=K)}}function I(D,M,F){let R=o.leftEye.value,U=o.rightEye.value,G=M?e.xr.getCamera().cameras:[];M?R.copy(G[0].viewport):R.set(0,0,r.x,r.y);let N=G.length>1;N?U.copy(G[1].viewport):U.copy(R);let q=Math.max(2,Math.round(Ut[4].v[3]*Math.min(1.5,R.w/1080))),H=Math.ceil(R.z/q),j=H+(N?Math.ceil(U.z/q):0),K=Math.ceil(Math.max(R.w,U.w)/q);(!Q||j!==Q.width||K!==Q.height)&&(Q?.dispose(),Q=new te.WebGLRenderTarget(j,K,{minFilter:te.NearestFilter,magFilter:te.NearestFilter,depthBuffer:!1,generateMipmaps:!1})),o.settings.value.fromArray(Ut[4].v),o.grid.value.set(q,H,N?2:1);let V=M?G[0]:D;o.lens.value.set(V.near,V.far,C||6,M?.51:1);let _=e.xr.enabled,O=e.info.render,J=O.calls,W=O.triangles,Y=O.lines,X=O.points;try{e.xr.enabled=!1,e.setRenderTarget(Q),e.render(w,d),o.plate.value=Q.texture}finally{e.setRenderTarget(F),e.xr.enabled=_,e.info.autoReset&&(O.calls+=J,O.triangles+=W,O.lines+=Y,O.points+=X)}}function T(D,M,F,R,U,G){let q=D==="ward"||D==="passage"||D==="pump"||-M.z>36&&-M.z<51&&M.x<-12.6&&M.x>-22.8?4.4:D==="river"?6.5:D==="stairs"?4.7:D==="ridge"?23:12.5,H=te.MathUtils.smoothstep(U,.68,.945)*(1-te.MathUtils.smoothstep(R,3,8.4));q=te.MathUtils.lerp(q,Math.max(1.15,R),H);let j=te.MathUtils.smoothstep(-F.y,.106,.535);q=te.MathUtils.lerp(q,1.57/Math.max(.16,-F.y),j),C=C>0?te.MathUtils.lerp(C,q,1-Math.exp(-5.51*G)):q}function S(D,M,F,R,U){let G=e.xr.isPresenting;if(!R&&!U){(b||z)&&E(),e.render(D,M);return}if(G||e.getDrawingBufferSize(r),p&&R===1&&!U){(b||z)&&E(),u=Math.floor(F*24),L(R),D.add(g),g.visible=!0;try{e.render(D,M)}finally{g.visible=!1,D.remove(g)}return}if(!s&&!G&&!U&&R!==4){z&&E(),(!b||b.image.width!==r.x||b.image.height!==r.y)&&(E(),b=new te.FramebufferTexture(r.x,r.y),b.minFilter=b.magFilter=te.LinearFilter),e.render(D,M),e.copyFramebufferToTexture(b),u=Math.floor(F*24),o.source.value=b,l.visible=!1,k(M,R,!1,!1);return}let N=e.getRenderTarget();if(G&&(!N||!e.xr.getCamera().cameras.length)){e.render(D,M);return}let q=G&&!!N.depthBuffer&&e.xr.getBaseLayer()?.ignoreDepthValues===!1,H=q||R===4||U,j=G?N.width:r.x,K=G?N.height:r.y;(!z||z.width!==j||z.height!==K||H!==!!z.depthTexture)&&(E(),z=new te.WebGLRenderTarget(j,K,{minFilter:te.LinearFilter,magFilter:te.LinearFilter,depthBuffer:!0,stencilBuffer:!1,generateMipmaps:!1,depthTexture:H?new te.DepthTexture(j,K,te.UnsignedIntType):null,resolveDepthBuffer:H,samples:Math.min(G?2:4,e.capabilities.maxSamples)}));let V=t.visible;if(!y||!U){try{t.visible=!1,e.setRenderTarget(z),e.render(D,M)}finally{t.visible=V,e.setRenderTarget(N)}u=Math.floor(F*24)}if(y=!!U,l.visible=V&&(G||!U&&R!==4),l.visible&&(l.position.copy(t.position),l.quaternion.copy(t.quaternion),l.scale.copy(t.scale)),o.source.value=z.texture,o.layerDepth.value=z.depthTexture,R===4&&I(M,G,N),p&&R===1){a.add(g),g.visible=!0;try{k(M,R,q,G)}finally{g.visible=!1,a.remove(g)}}else k(M,R,q,G)}return{draw:S,release:P,track:T}}function ar({live:e,immersive:t,onPause:o,query:a}){let l=u=>document.getElementById(u),r=[l("printGame")],i=l("printRoll"),m=l("pinPhoto"),B=l("savePhoto"),n=["\u539F\u753B","\u8F7B\u80F6\u7247","\u4E2D\u80F6\u7247","\u91CD\u80F6\u7247","\u50CF\u7D20"],f=!1,c=!1,p=null,s=0,x=a.get("filter")?.toUpperCase()??"A",g=Ut.findIndex((u,C)=>u.id===x||String(C)===x),v=g<0?1:g,w=Ut.map(({name:u,id:C},E)=>{let P=document.createElement("button"),L=document.createElement("b");L.textContent=C;let k=document.createElement("kbd");return k.textContent=String(E),P.type="button",P.append(L,u,k),P.onclick=()=>{h(E),f||A()},i.append(P),P});function d(){l("printValue").textContent=n[v];for(let u=0;u<w.length;u++)w[u].setAttribute("aria-pressed",String(v===u))}function h(u){v=u,d(),t()&&(s=performance.now()+1700)}function A(){i.hidden=!0,p=null;for(let u of r)u.setAttribute("aria-expanded","false")}function b(){if(!p)return;let u=p.getBoundingClientRect();i.style.left=Math.max(8,Math.min(innerWidth-i.offsetWidth-8,u.left))+"px",i.style.top=Math.max(6,Math.min(innerHeight-i.offsetHeight-6,u.bottom+9))+"px"}for(let u of r)u.onclick=()=>{let C=p!==u;A(),C&&(p=u,i.hidden=!1,u.setAttribute("aria-expanded","true"),b())};addEventListener("resize",b),document.addEventListener("pointerdown",u=>{p&&!i.contains(u.target)&&!p.contains(u.target)&&A()},!0);function z(u){u===f||u&&(!e()||t())||(f=u,A(),c=!1,l("hud").classList.toggle("frozen",u),B.hidden=!u,m.textContent=u?"\u7EE7\u7EED":"\u5B9A\u683C",m.setAttribute("aria-pressed",String(u)),o(u))}m.onclick=()=>z(!f),B.onclick=()=>{f&&(c=!0,A())};function Q(u){if(!c)return;c=!1;let C="HOYOhorror-"+Ut[v].f+".png";u.toBlob(E=>{if(!E)return;let P=document.createElement("a");P.href=URL.createObjectURL(E),P.download=C,P.click(),setTimeout(()=>URL.revokeObjectURL(P.href),3e3)},"image/png")}function y(){h((v+1)%Ut.length),A()}return addEventListener("keydown",u=>{if(!(u.ctrlKey||u.metaKey||u.altKey||u.repeat)){if(u.code==="Escape"&&(p||f)){if(p){let C=p;A(),C.focus()}else z(!1);u.preventDefault(),u.stopImmediatePropagation();return}e()&&(/^(Digit|Numpad)[0-4]$/.test(u.code)&&(h(+u.code.slice(-1)),A(),u.preventDefault()),u.code==="KeyV"&&(u.preventDefault(),y()),u.code==="KeyP"&&e()&&!t()&&(u.preventDefault(),z(!f)),u.code==="Space"&&u.target.closest?.("#printRoll, .printPick, #pinPhoto, #savePhoto")&&u.stopImmediatePropagation())}},!0),d(),{get index(){return v},get frozen(){return f},next:y,close:A,save:Q,notice(){return s>performance.now()?"\u6EE4\u955C  /  "+Ut[v].name:""},defaults(){v=g<0?1:g,d()},reset(){z(!1),s=0,A()}}}import*as Wr from"./lib/three.module.min.js";import*as tt from"./lib/three.module.min.js";import*as Re from"./lib/three.module.min.js";var xt=[[-44,19.43074,-.974,7.261],[-17,15.85026,-2.44,5.7122],[10,10.3875,-3.24477,5.1644],[29,4.45439,-5.95278,1.829],[53,15.75892,-11.28,-3.3733],[75,11.4,-9.67626,-1.0996],[103,12.38518,-9.93525,-1.2559],[129,6.18076,-13.73772,-5.6933],[156,22.09696,-11.37255,-3.6467]],Ht=[{i:5,bone:9,hinge:-4.5536,release:8.87,bend:.792,fall:.19,feed:0},{i:3,bone:10,hinge:-1.2938,release:12.71,bend:.612,fall:-.149,feed:2}],{sin:st,cos:d1,max:W1,min:ir,PI:ai}=Math,ri=(e,t,o)=>e+(t-e)*o;function J1(e,t,o){let a=W1(0,ir(1,(o-e)/(t-e)));return a*a*(3-2*a)}var qt=Array.from({length:11},()=>new Re.Matrix4),Y1={feeder:{value:qt}},cr=e=>e===3?10:e===5?9:e,lr=[-1.27,.34,1.27];function p1(e,t,o){let[a,l,,r]=xt[e];return o.set(l+lr[t],r,-a).applyMatrix4(qt[cr(e)])}var si=new Re.Euler,rr=new Re.Matrix4;function sr(e,t,o,a,l,r,i){e.makeRotationFromEuler(si.set(r,i,l,"ZXY"));let m=e.elements;m[12]=t-t*m[0]-o*m[4]-a*m[8],m[13]=o-t*m[1]-o*m[5]-a*m[9],m[14]=a-t*m[2]-o*m[6]-a*m[10]}function so(e,t){for(let o=0;o<9;o++){let[a,l,r]=xt[o],i=a*.084+l*.191,m=J1(1.5,7.58,e-Math.abs(a-51)*.027),B=.56*st(t*1.673+i)+.31*d1(t*3.174+i*.63)+.13*st(t*4.5+o*1.22),n=.0011*B+m*(.025+.037*B+.006*st(t*2.11+o*5.1));sr(qt[o],l,r,-a,n,(64e-5+m*.018)*st(1.84*t+i),.0171*m*d1(t*1.71+i))}for(let{i:o,bone:a,hinge:l,release:r,bend:i,fall:m}of Ht){let B=W1(0,e-r),[n,f]=xt[o],c=J1(0,.564,B),p=i*(c+.23*st(9.73*(B-.33))*Math.exp(-W1(0,B-.42)*2.28)*c),s=c*(.094*st(1.627*t+n*.184)+.042*d1(3.152*t+o));sr(rr,f,l,-n,p+s,m*c+.053*st(t*2.217+o)*c,.093*c*st(3.73*t+n)),qt[a].multiplyMatrices(qt[o],rr)}}var fr=`
#ifdef POWERLINE
uniform mat4 feeder[11];
#ifdef CABLE
attribute vec4 wireFrom,wireTo;
#else
attribute float supportID;
#endif
void followLine(inout vec3 p,inout vec3 n){
 #ifdef CABLE
 int a=int(wireFrom.w+.1),b=int(wireTo.w+.1);
 vec3 A=(feeder[a]*vec4(wireFrom.xyz,1.)).xyz-wireFrom.xyz;
 vec3 B=(feeder[b]*vec4(wireTo.xyz,1.)).xyz-wireTo.xyz;
 // The attachment of each span is exact even after UV quantisation.
 float frac0=fract(floor(uv.x*44.+.5)/44.);
 float line=floor(uv.y+.5);
 float span=sin(3.14159265*frac0);
 float wave=clock*2.928-p.z*.247+line*.416;
 float wind=storm*(.473*sin(wave)+.179*cos(wave*1.711+line*.194));
 float tension=clamp(.281*length(B-A),.0,1.);
 float roll=.027*sin(.946*clock+line*.526-p.z*.142)+wind;
 p+=mix(A,B,frac0);
 p.x+=span*(roll-.477*storm);
 p.y+=span*(.147*wind*sin(wave*.774)-.263*tension+.124*storm*sin(4.01*clock-line*.847+1.047*wave));
 #else
 mat4 mount=feeder[int(supportID+.1)];
 p=(mount*vec4(p,1.)).xyz;
 n=mat3(mount)*n;
 #endif
}
#endif
`;function ni(e){let t=0;for(let o=1;o<9;o++)Math.abs(e+xt[o][0])<Math.abs(e+xt[t][0])&&(t=o);return t}function ii(e){let t=e.index.array,o=e.attributes.position,a=[],l=[],r=[];for(let f=0;f<t.length;f+=3){let c=t[f],p=t[f+1],s=t[f+2],x=ni((o.getZ(c)+o.getZ(p)+o.getZ(s))/3),g=Ht.find(d=>d.i===x),v=g?.hinge??1/0,w=[o.getY(c),o.getY(p),o.getY(s)];if(Math.max(...w)<v+.005){a.push(c,p,s),l.push(x,x,x);continue}if(Math.min(...w)>v-.005){a.push(c,p,s),l.push(g.bone,g.bone,g.bone);continue}for(let d=0;d<2;d++){let h=[],A=[c,p,s];for(let b=0;b<3;b++){let z=(b+1)%3;w[b]>v==!!d&&h.push(A[b]),w[b]>v!=w[z]>v&&h.push(-r.push([A[b],A[z],(v-w[b])/(w[z]-w[b])]))}for(let b=2;b<h.length;b++){a.push(h[0],h[b-1],h[b]);let z=d?g.bone:x;l.push(z,z,z)}}}let i=new Map,m=[],B=[],n=[];for(let f=0;f<a.length;f++){let c=a[f],p=c*16+l[f],s=i.get(p);s===void 0&&(s=m.length,i.set(p,s),m.push(c),B.push(l[f])),n.push(s)}for(let[f,c]of Object.entries(e.attributes)){let p=c.itemSize,s=new c.array.constructor(p*m.length);for(let x=0;x<m.length;x++){let g=m[x];if(g>=0){for(let h=0;h<p;h++)s[x*p+h]=c.array[p*g+h];continue}let[v,w,d]=r[-g-1];for(let h=0;h<p;h++)s[x*p+h]=ri(c.array[p*v+h],c.array[p*w+h],d)}e.setAttribute(f,new Re.BufferAttribute(s,p,c.normalized))}e.setIndex(n),e.setAttribute("supportID",new Re.Uint8BufferAttribute(B,1)),e.computeBoundingSphere(),e.boundingSphere.radius+=6}function dr(e,t){if(t==="Mast"||t==="Bracket"){if(ii(e),t==="Mast"){let{position:r,supportID:i,uv:m}=e.attributes;for(let f=0;f<r.count;f++){let c=i.getX(f),[p,s,x]=xt[c>8?Ht[c-9].i:c],g=.5+Math.atan2(r.getZ(f)+p,-(r.getX(f)-s))/6.28318531;m.setXY(f,g,(r.getY(f)-x)*.433+p*.211)}let B=e.index.array,n=new Map;for(let f=0;f<B.length;f+=3){let c=m.getX(B[f]),p=m.getX(B[f+1]),s=m.getX(B[f+2]);if(!(Math.max(c,p,s)-Math.min(c,p,s)<.5))for(let x=f;x<f+3;x++){let g=B[x];m.getX(g)>=.5||(n.has(g)||n.set(g,r.count+n.size),B[x]=n.get(g))}}for(let[f,c]of Object.entries(e.attributes)){let p=c.itemSize,s=new c.array.constructor(p*(r.count+n.size));s.set(c.array);for(let[x,g]of n){for(let v=0;v<p;v++)s[g*p+v]=c.array[x*p+v];f==="uv"&&s[g*p]++}e.setAttribute(f,new Re.BufferAttribute(s,p,c.normalized))}}return}if(t!=="Conductor")return;let{uv:o}=e.attributes,a=[],l=[];for(let r=0;r<o.count;r++){let i=Math.round(o.getX(r)*44)/44,m=Math.min(7,Math.floor(i)),B=lr[Math.round(o.getY(r))];for(let n of[m,m+1]){let[f,c,,p]=xt[n];(n===m?a:l).push(c+B,p,-f,cr(n))}i===8&&a.splice(a.length-4,4,...l.slice(-4))}e.setAttribute("wireFrom",new Re.Float32BufferAttribute(a,4)),e.setAttribute("wireTo",new Re.Float32BufferAttribute(l,4))}var ci=new Re.Vector3,li=new Re.Vector3,O1=new Re.Vector3;function nr(e,t,o){return O1.fromBufferAttribute(e,t),o.copy(O1).applyMatrix4(qt[e.getW(t)]).sub(O1)}function pr(e,t,o,a,l){let r=e.attributes;if(l.fromBufferAttribute(r.position,t),r.supportID)return l.applyMatrix4(qt[r.supportID.getX(t)]);let i=nr(r.wireFrom,t,ci),m=nr(r.wireTo,t,li),B=Math.round(r.uv.getX(t)*44)%44/44,n=Math.round(r.uv.getY(t)),f=st(ai*B),c=a*2.928-l.z*.247+n*.416,p=J1(1.7,16.3,o),s=p*(.473*st(c)+.179*d1(c*1.711+n*.194)),x=ir(1,.281*i.distanceTo(m)),g=.027*st(.946*a+n*.526-l.z*.142)+s;return l.add(i.lerp(m,B)),l.x+=f*(g-.477*p),l.y+=f*(.147*s*st(c*.774)-.263*x+.124*p*st(4.01*a-n*.847+1.047*c)),l}var _1=Ht.map(()=>new Re.Vector4),X1=Ht.map(()=>new Re.Vector4);Object.assign(Y1,{hotFeet:{value:_1},arcHeads:{value:X1}});var Zt=`
uniform vec4 arcHeads[2],hotFeet[2];
vec3 incident6(vec3 p,vec3 n) {
  vec3 light6=vec3(.0);
  for(int i=0;i<2;i++){
    vec3 x=arcHeads[i].xyz-p;
    vec3 h=hotFeet[i].xyz-p;
    float d2=dot(x,x),r2=dot(h,h);
    float angle6=.21+.79*max(.0,dot(x,n)*inversesqrt(.011+d2));
    light6+=vec3(.34,.623,1.)*arcHeads[i].w*(angle6*3.77/(.341+.241*d2));
    light6+=vec3(1.,.223,.039)*hotFeet[i].w*(.72+.493*max(.0,dot(h,n)*inversesqrt(.01+r2)))/(.35+.62*r2);
  }
  return light6;
}
`;var{max:ur,min:fi,abs:g1,sin:u1,cos:gr,hypot:tc}=Math;function m1(e,t,o){let a=fi(1,ur(0,(o-e)/(t-e)));return a*a*(3-2*a)}function mr(e,t){let o=(e||[]).map(([r,i,m,B])=>({id:r,k:r*16,r:i,width:m,hull:Float32Array.from(B,n=>n*1e-4),phase:r*237.513%6.28,raw:new Float32Array(16),surface:null,moving:0,shadow:0,cx:0,cz:0}));function a(r){for(let i of o)i.saved&&r.set(i.raw,i.k)}function l(r,i){for(let m of o){let{k:B,r:n,hull:f,phase:c,raw:p}=m;p.set(r.subarray(B,B+16)),m.saved=!0;let s=r[B+3],x=r[B+7],g=r[B+11];if(m.shadow=0,r[B+15]>.5||s>19.6||s<-23.5||g<-122||g>-21.67||x>=3.1)continue;let v=m.surface;if(!v||g1(s-v.x)+g1(g-v.z)>.044){let k=t(-g,s);if(!Number.isFinite(k)||x>k+1.52)continue;let I=.55*n,T=(t(-g,s+I)-t(-g,s-I))/(2*I),S=(t(-g-I,s)-t(-g+I,s))/(2*I);if(!Number.isFinite(T+S))continue;m.surface=v={x:s,z:g,h:k,dx:T,dz:S}}let{dx:w,dz:d}=v;if(g1(w)+g1(d)>1.34)continue;let h=x-v.h-(s-v.x)*w-(g-v.z)*d;if(r[B+14]=v.h,h>n+.77||h<-.317)continue;if(i>16.31){let k=c+i*(.762+.127*c)+u1(.451*i-g*.14)*.66,D=(.13+.87*(.5+.5*u1(k))**3)*m1(16.31,18.84,i)*(1-m1(.083,.44,n)*.782)*(.276*u1(9.3*i+.889*c)+.132*gr(15.7*i+c));m.moving=D;let M=gr(D),F=u1(D);for(let R=0;R<3;R++){let U=p[R],G=p[R+4];r[B+R]=M*U-F*G,r[B+4+R]=U*F+G*M}s-=F*n*.381,g+=F*n*.277,r[B+3]=s,r[B+11]=g}let A=v.h+(s-v.x)*w+(g-v.z)*d,b=r[B+4]-r[B]*w-r[B+8]*d,z=r[B+5]-r[B+1]*w-r[B+9]*d,Q=r[B+6]-r[B+2]*w-r[B+10]*d,y=0,u=0,C=0;for(let k=0;k<f.length;k+=3){let I=f[k],T=f[k+1],S=f[k+2],D=b*I+z*T+Q*S;D<y&&(y=D,u=r[B]*I+r[B+1]*T+r[B+2]*S,C=r[B+8]*I+r[B+9]*T+r[B+10]*S)}let E=.006+n*.097,P=A-y-E,L=1-m1(.037,n+.242,h);r[B+7]=x+ur(0,P-x)*L,r[B+14]=A,r[B+12]=n,m.shadow=1-m1(.01,.31+n*.795,r[B+7]-P),m.cx=s+.251*u,m.cz=g+.251*C,m.baseY=A,m.lift=r[B+7]-P}}return{prepare:a,regrade:l,stones:o}}import*as ve from"./lib/three.module.min.js";import*as h1 from"./lib/three.module.min.js";var vr=`
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler3D;
precision highp sampler2DArray;
precision highp samplerCube;
#define HIGH_PRECISION
#define texture2D texture
#define textureCube texture
uniform mat4 viewMatrix;
uniform vec3 cameraPosition;
`,hr=vr+`
#define attribute in
#define varying out
uniform mat4 modelMatrix;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
uniform mat3 normalMatrix;
in vec3 position;
in vec3 normal;
in vec2 uv;
`,di=vr+`
#define varying in
layout(location=0) out highp vec4 pixelValue6;
#define gl_FragColor pixelValue6
`;function se(e){return new h1.RawShaderMaterial({...e,glslVersion:h1.GLSL3,vertexShader:e.vertexShader.startsWith(hr)?e.vertexShader:hr+e.vertexShader,fragmentShader:di+e.fragmentShader})}import*as Ee from"./lib/three.module.min.js";var Z=/Mobile|PICO|Oculus|Android|XRBrowser|Wolvic|Quest|Vive|Headset/i.test(navigator.userAgent)||globalThis.matchMedia?.("(pointer:coarse)")?.matches===!0,Br=Ee.Vector3,no={solarMap:{value:null},solarMatrix:{value:new Ee.Matrix4},solarPixel:{value:new Ee.Vector2},solar:{value:new Br(.898,.276,-.344).normalize()},day:{value:1},lightning:{value:0}},et=`
uniform highp sampler2DShadow solarMap;
uniform mat4 solarMatrix;
uniform vec2 solarPixel;
uniform vec3 solar;
uniform float day,lightning;
float pcfSun(vec3 p,vec3 n){
 if(day<.002)return 0.;
 float cost=max(0.,dot(n,solar));
 vec3 q=(solarMatrix*vec4(p+n*(.014+.032*(1.-cost)),1.)).xyz*.5+.5;
 float fade=smoothstep(.398,.493,max(abs(q.x-.5),abs(q.y-.5)));
 if(fade>.999||q.z<=0.||q.z>=1.)return 1.;
 q.z-=.000052+(1.-cost)*.000083;
 #ifdef SIMPLE_PCF
 float s=texture(solarMap,q);
 #else
 vec2 o=solarPixel*vec2(.67,.24);
 float s=.25*(texture(solarMap,vec3(q.xy+o,q.z))+texture(solarMap,vec3(q.xy-o,q.z))+
             texture(solarMap,vec3(q.xy+vec2(o.y,-o.x),q.z))+texture(solarMap,vec3(q.xy-vec2(o.y,-o.x),q.z)));
 #endif
 return mix(s,1.,fade);
}`;function wr(){let e=new Ee.Scene,t=new Ee.OrthographicCamera(-48,48,17,-17,.2,210),o=Z?2048:3584,a=Z?1152:2048,l=new Ee.DepthTexture(o,a,Ee.UnsignedIntType);l.compareFunction=Ee.LessEqualCompare,l.minFilter=l.magFilter=Ee.LinearFilter;let r=new Ee.WebGLRenderTarget(o,a,{depthTexture:l,depthBuffer:!0,generateMipmaps:!1}),i=no.solarMatrix.value,m=[],B=new Br(1e5,0,0),n=-1,f=-1,c=!1;function p(g,v=!1){let w=g.material,d=v&&w.defines?.BARK===1,h=se({uniforms:v&&!d?{}:w.uniforms,side:Ee.DoubleSide,defines:v&&!d?{}:w.defines,colorWrite:!1,vertexShader:d?w.vertexShader:v?"void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}":mo+`
    void main(){
      vec3 p=position,n=normal,rest;float style;
      deform(p,n,style,rest);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
    }`,fragmentShader:"void main(){gl_FragColor=vec4(1.);}"}),A=new Ee.Mesh(g.geometry,h);A.matrixAutoUpdate=!1,A.frustumCulled=g.frustumCulled,e.add(A),m.push([g,A])}function s(g,v,w,d){if(c=!1,x(w)&&n>=0){n=w;return}let h=B.distanceToSquared(v)>64,A=w!==n&&w<12.4;if(!h&&!A&&n>=0||!h&&d>=f&&d-f<(Z?1/18:1/36)&&w>=n)return;h&&B.copy(v),n=w,f=d,c=!0;let b=no.solar.value;t.position.copy(B).addScaledVector(b,105),t.lookAt(B),t.updateMatrixWorld(),i.multiplyMatrices(t.projectionMatrix,t.matrixWorldInverse);let z=i.elements;t.projectionMatrix.elements[12]+=Math.round(z[12]*o*.5)*2/o-z[12],t.projectionMatrix.elements[13]+=Math.round(z[13]*a*.5)*2/a-z[13],i.multiplyMatrices(t.projectionMatrix,t.matrixWorldInverse);for(let[u,C]of m)u.updateWorldMatrix(!0,!1),C.matrix.copy(u.matrixWorld),C.matrixWorldNeedsUpdate=!0,C.visible=u.visible;let Q=g.getRenderTarget(),y=g.xr.enabled;try{g.xr.enabled=!1,g.setRenderTarget(r),g.render(e,t)}finally{g.setRenderTarget(Q),g.xr.enabled=y}no.solarMap.value=l,no.solarPixel.value.set(1/o,1/a)}function x(g){return g>10.22&&no.day.value<.002}return{add:p,render:s,compile:g=>g.compile(e,t),updated:()=>c,reset(){c=!1,n=-1,f=-1,B.x=1e5}}}var So=Z?640:1152,pi=.05,yr=Z?10.5:16,$1=new ve.Matrix4,v1={handDepth:{value:null},handProject:{value:$1},handTexel:{value:new ve.Vector2(1/So,yr)}},Qr=`
uniform highp sampler2DShadow handDepth;
uniform mat4 handProject;
uniform vec2 handTexel;
float localBeam(vec3 point){
 if(beam<.5)return 0.;
 vec3 ray=point-lamp;float l=max(.0001,length(ray));
 vec3 toLight=-ray/l;
 float c=-dot(dir,toLight);
 float spot=.214*smoothstep(.769,.971,c)+.824*smoothstep(.919,.984,c);
 if(spot<.00001||l>handTexel.y)return 0.;
 vec3 normal=normalize(N);
 #ifdef WARD
    normal=vec3(normal.z,normal.y,-normal.x);
 #endif
 float nl=dot(normal,toLight);
 if(nl<0.)normal=-normal;
 float cosL=abs(nl);
 float bias=l*handTexel.x;
 // The normal bias is in metres. A constant clip-space depth bias would
 // detach distant shadows from their feet and erase the thin hanger bolts.
 vec3 B=point+normal*bias*(.413+1.722*sqrt(1.-clamp(cosL*cosL,0.,1.)))+toLight*(.00031+.428*bias);
 vec4 h=handProject*vec4(B,1.);
 vec3 q=h.xyz/max(.001,h.w)*.5+.5;
 float v=1.;
 if(q.z>0.&&q.z<1.&&h.w>.046){
   #ifdef MOBILE
      v=texture(handDepth,q);
   #else
      vec2 a=vec2(.77,.29)*handTexel.x,b=vec2(a.y,-a.x);
      v=.25*(texture(handDepth,vec3(q.xy+a,q.z))+texture(handDepth,vec3(q.xy-a,q.z))+
        texture(handDepth,vec3(q.xy+b,q.z))+texture(handDepth,vec3(q.xy-b,q.z)));
   #endif
 }
 float visibility=mix(1.,v,smoothstep(.057,.094,l));
 float falloff=1.-smoothstep(handTexel.y*.771,handTexel.y,l);
 float lambert=.276+.724*sqrt(cosL);
 return falloff*spot*lambert*(.051+.949*visibility)/(.771+.076*l*l);
}
`,xr=new ve.Frustum,gi=new ve.Box3,Z1=new ve.Vector3,ui=new ve.Vector3,br=new ve.Vector3,Ar=new ve.Vector3,io,Et,Fo,Cr=[],Do=-1;function mi(e){let t={};for(let a of["BODY","RAIL","SALVIA","POWERLINE","TIMBER_POLE"])e.defines?.[a]&&(t[a]=1);let o=t.BODY||t.POWERLINE;return se({uniforms:o?e.uniforms:{},defines:t,side:ve.DoubleSide,colorWrite:!1,depthTest:!0,depthWrite:!0,vertexShader:o?mo+`
    void main(){
      vec3 p=position,n=normal,rest;float style;
      deform(p,n,style,rest);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
    }`:"void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",fragmentShader:"void main(){gl_FragColor=vec4(1.);}"})}function Er(e){if(io)return;let t=new ve.DepthTexture(So,So,ve.UnsignedIntType);t.compareFunction=ve.LessEqualCompare,t.minFilter=t.magFilter=ve.LinearFilter,Fo=new ve.WebGLRenderTarget(So,So,{depthTexture:t,depthBuffer:!0,generateMipmaps:!1}),io=new ve.Scene,Et=new ve.PerspectiveCamera(82,1,pi,yr);let o=new Map;e.traverse(a=>{if(!a.isMesh||a.isInstancedMesh)return;let l=a.material;if(!l?.uniforms?.repeatScale||l.transparent||!l.depthWrite)return;let r=a.name||a.parent.name||"";if(l.defines?.WARD_LIGHT||l.defines?.EMIT||l.defines?.FLEET||l.defines?.TINTED||/(?:_Water|_Drop|_Froth|_Window|_Bulb|_Small|_Lens|_Needle|_Dial|_Glass|_Paper|Void|Heath|Settlement|Conductor|Surface|Tree)$/.test(r))return;o.has(l)||o.set(l,mi(l));let i=new ve.Mesh(a.geometry,o.get(l));i.name=r,i.matrixAutoUpdate=!1,i.frustumCulled=!0;let m=a.geometry.userData.lightBounds;!m&&!l.defines?.BODY&&!l.defines?.POWERLINE&&(a.geometry.boundingBox||a.geometry.computeBoundingBox(),m=a.geometry.boundingBox.clone().expandByScalar(.01)),a.geometry.userData.viewCuts&&(i.onBeforeRender=a.onBeforeRender,i.onAfterRender=a.onAfterRender),io.add(i),Cr.push({source:a,proxy:i,box:m})})}function Mr(e){if(!io)return;e.compile(io,Et);let t=e.getRenderTarget();try{e.setRenderTarget(Fo),e.clear(),v1.handDepth.value=Fo.depthTexture}finally{e.setRenderTarget(t)}}function kr(e,t,o,a,l){if(t){e.lamp.value.copy(t.pos),e.dir.value.copy(t.forward);return}e.lamp.value.copy(o),e.dir.value.copy(l),e.beam.value>.5&&(Z1.set(.116,-.108,-.025).applyQuaternion(a),e.lamp.value.add(Z1),e.dir.value.addScaledVector(Z1,-.607).normalize())}function zr(e,t,o){if(!io||t.beam.value<.5){Do=-1;return}let a=t.lamp.value,l=t.dir.value;if(Do>=0&&o>=Do&&br.distanceToSquared(a)<1e-7&&Ar.distanceToSquared(l)<1e-7&&o-Do<(t.seconds5.value>.35?.016:.089))return;br.copy(a),Ar.copy(l),Do=o,Et.position.copy(a),Et.up.set(0,1,0),Math.abs(l.y)>.9999&&Et.up.set(1,0,0),Et.lookAt(ui.copy(a).add(l)),Et.updateMatrixWorld(),$1.multiplyMatrices(Et.projectionMatrix,Et.matrixWorldInverse),xr.setFromProjectionMatrix($1);for(let{source:m,proxy:B,box:n}of Cr){let f=m;for(;f&&f.visible;)f=f.parent;if(B.visible=!f,!f){if(m.updateWorldMatrix(!0,!1),n&&!xr.intersectsBox(gi.copy(n).applyMatrix4(m.matrixWorld))){B.visible=!1;continue}B.matrix.copy(m.matrixWorld),B.matrixWorldNeedsUpdate=!0}}let r=e.getRenderTarget(),i=e.xr.enabled;try{e.xr.enabled=!1,e.setRenderTarget(Fo),e.render(io,Et),v1.handDepth.value=Fo.depthTexture}finally{e.setRenderTarget(r),e.xr.enabled=i}}var pt=`
uniform highp sampler2DShadow handDepth;
uniform mat4 handProject;
uniform vec2 handTexel;
float filteredTorch(vec3 p){
 if(beam<.5)return 0.;
 vec3 v=p-lamp;
 float len=max(.001,length(v));
 float c=dot(v,dir)/len;
 if(c<.769||len>handTexel.y)return 0.;
 float spot=.214*smoothstep(.769,.971,c)+.824*smoothstep(.919,.984,c);
 vec4 q=handProject*vec4(p-v*(2.614*handTexel.x+.001/len),1.);
 vec3 uv=.5+.5*q.xyz/max(.0001,q.w);
 float pass=uv.z>.01&&uv.z<1.?.103+.897*texture(handDepth,uv):1.;
 return spot*pass*(1.-smoothstep(.771*handTexel.y,handTexel.y,len))/(.902+.089*len*len);
}
`;import*as Ir from"./lib/three.module.min.js";var ho={ward5:1941121,vale5:4837640,movement5:12515329,meadow5:2326952,grove5:443934,ranges5:749665,works5:4773853,habitat6:2396368,shore6:50574,flora6:215430,outLight:4822405,inLight:3829586,worksLight:3092658,duff:2640031,mist:92326,field:482150,crowns5:695462,conifer:790670,thatch5:1481474,sward:1995722,frond:148982,sedge:49106,groundcover:244494,asphalt:1488392,nasphalt:2909758,grass:559526,ngrass:932656,earth:2103156,nearth:2747226,wall:1239812,nwall:662376,rust:1531450,nrust:1665956,wood:424456,nwood:514550,road:1811556,nroad:2208546,paint:95382,npaint:119538,oak:137174,noak:90384,slab:153854,nslab:504644,bark:335586,nbark:481674,stone:255130,nstone:354446,oxide:795454,noxide:754302,peel:307682,npeel:188246,schist:932672,nschist:1663338,talus:436722,ntalus:666260,marl:392670,nmarl:558964,lichen:1085194,nlichen:897248,plinth:1203936,nplinth:1675604,vein:166388,nvein:420902,Tile:1563338,nTile:1032824,Iron:321458,nIron:214600,Plaster:1602246,nPlaster:2307008,Steel:518284,nSteel:193884,Trim:303278,nTrim:301890,Deck:1015760,nDeck:388442,Edge:422004,nEdge:128044,Enamel:2226832,nEnamel:1556370,Sling:233826,nSling:260432,Hoist:373244,nHoist:306704,Boom:676732,nBoom:621760,Copper:341758,nCopper:252222};var Pr=new Map,hi=Object.values(ho).reduce((e,t)=>e+t,0),ea="",Dr=0,Tr=-1;function Ro(e,t){if(!Object.hasOwn(ho,e))return;let o=Pr.get(e)||0,a=Math.min(t??ho[e],ho[e]);Dr+=a-o,Pr.set(e,a)}function Sr(e,t){if(!Object.hasOwn(ho,e)||!globalThis.TransformStream)return t;let o=0;return t.pipeThrough(new TransformStream({transform(a,l){o+=a.byteLength,Ro(e,o),l.enqueue(a)}}))}function co(e=""){let t=Math.min(100,Math.floor(Dr*100/hi)),o=e||(t===100?"\u6B63\u5728\u51C6\u5907\u573A\u666F":"\u8BFB\u53D6\u573A\u666F\u3000"+t+"%");return(o!==ea||Tr!==t)&&(Tr=t,ea=o,document.getElementById("loadstatus").textContent=o,document.getElementById("read").style.transform="scaleX("+t/100+")"),o}var Lr=!1;async function Fr(e,t,o,a,l,r,i){if(Lr)return;let m=new Ir.WebGLRenderTarget(24,24);try{let B,n=e.getRenderTarget(),f=e.xr.enabled;try{e.compile(t,o),e.xr.enabled=!1,e.setRenderTarget(m),r.compile(e),Mr(e),B=e.compileAsync?e.compileAsync(t,o):Promise.resolve(e.compile(t,o))}finally{e.setRenderTarget(n),e.xr.enabled=f}let c=[...new Set(Object.values(a))].filter(b=>b.isTexture),p=0,s=b=>{let z=b.image;return!b.flipY&&globalThis.createImageBitmap&&z instanceof HTMLImageElement?createImageBitmap(z,{premultiplyAlpha:"none",colorSpaceConversion:"none"}).catch(()=>null):Promise.resolve(null)},x=Math.min(5,c.length),g=c.slice(0,x).map(s),v=performance.now();try{for(;p<c.length&&l();){let b=c[p],z=b.image,Q=await g.shift();p+x<c.length&&g.push(s(c[p+x]));try{Q&&(b.image=Q),l()&&e.initTexture(b)}finally{Q&&(b.image=z,Q.close())}p++,(performance.now()-v>8||p===c.length)&&(co("\u51C6\u5907\u6750\u8D28\u3000"+p+" / "+c.length),await new Promise(y=>setTimeout(y,3)),v=performance.now())}}finally{for(let b of g)b.then(z=>z?.close())}if(!l()||(co("\u6B63\u5728\u51C6\u5907\u5149\u7167"),await B,!l())||(co("\u9884\u70ED\u53CC\u773C\u6750\u8D28"),!l()))return;r.render(e,i,0,0);let w=e.xr.enabled,d=e.getRenderTarget(),h=[],A=new Map;try{e.xr.enabled=!1,t.traverse(b=>{if(!b.isObject3D||(h.push([b,b.visible,b.frustumCulled]),b.visible=!0,b.frustumCulled=!1,!b.isMesh||A.has(b.geometry)))return;let z=b.geometry,{start:Q,count:y}=z.drawRange;A.set(z,[Q,y]),z.setDrawRange(Q,Math.min(3,y))}),e.setRenderTarget(m),e.render(t,o)}finally{e.setRenderTarget(d),e.xr.enabled=w;for(let[b,z,Q]of h)b.visible=z,b.frustumCulled=Q;for(let[b,[z,Q]]of A)b.setDrawRange(z,Q)}Lr=!0}finally{m.dispose()}}function Rr(){return ea}async function it(e){let t=await fetch("res/"+e+".bin?v=5");if(!t.ok)throw Error(e+" "+t.status);let o=await new Response(Sr(e,t.body).pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();Ro(e);let a=new DataView(o),l=a.getUint32(0,!0);return{bytes:a,meta:JSON.parse(new TextDecoder().decode(new Uint8Array(o,4,l))),off:l+4}}function fo(e,t,o=!1){let{bytes:a}=e,l=e.off,[r,i,m,B,n,f]=t,c=new tt.BufferGeometry,p=new Float32Array(3*i),s=new Float32Array(2*i),x=(w,d,h,A=!1)=>c.setAttribute(w,new tt.BufferAttribute(d,h,A));for(let w=0;w<5;w++)for(let d=0;d<i;d++){let h=B[w]+a.getUint16(l,!0)*n[w];l+=2,w<3?p[3*d+w]=h:s[2*d+w-3]=h}x("position",p,3),x("uv",s,2);function g(w,d,h,A=!1){let b=new w(i*d);for(let z=0;z<d;z++)for(let Q=0;Q<i;Q++)b[Q*d+z]=h===2?A?a.getInt16(l,!0):a.getUint16(l,!0):A?a.getInt8(l):a.getUint8(l),l+=h;return b}x("normal",g(Int8Array,3,1,!0),3,!0),f&&(x("bakeUV",g(Uint16Array,2,2),2,!0),x("bounceRGB",g(Uint8Array,3,1),3,!0)),o&&(x("jointID",g(Uint16Array,1,2),1),x("paintID",g(Uint8Array,1,1),1),r==="steel"&&x("bend",g(Int16Array,3,2,!0),3));let v=i<65536?new Uint16Array(m):new Uint32Array(m);return new Uint8Array(v.buffer).set(new Uint8Array(a.buffer,l,v.byteLength)),l+=v.byteLength,e.off=l,c.setIndex(new tt.BufferAttribute(v,1)),c.computeBoundingSphere(),c}var mo=`
uniform float seconds5,clock,storm,utility;
${fr}
#ifdef BODY
uniform highp sampler2D transforms;
attribute float jointID;
attribute float paintID;
#ifdef RAIL
attribute vec3 bend;
#endif
#endif
void deform(inout vec3 p,inout vec3 n,out float style,out vec3 rest) {
  rest=p;style=-1.;
  #ifdef BODY
  style=paintID;
  int idx=int(jointID+.1);
  ivec2 start=ivec2(4*(idx%256),idx/256);
  vec4 a=texelFetch(transforms,start,0),b=texelFetch(transforms,start+ivec2(1,0),0);
  vec4 c=texelFetch(transforms,start+ivec2(2,0),0);
  #ifdef RAIL
  vec4 flex=texelFetch(transforms,start+ivec2(3,0),0);
  p+=bend*flex.x/4096.;
  #endif
  #ifdef SALVIA
  if((idx==403&&seconds5>=11.979)||(idx==444&&seconds5>=11.708))p=vec3(0.);
  // Fracture interiors are not exposed until their parent pane breaks free.
  if(style>10.5&&style<11.5&&texelFetch(transforms,start+ivec2(3,0),0).y>.5)p=vec3(0.);
  #endif
  vec4 q=vec4(p,1.);
  p=vec3(dot(q,a),dot(q,b),dot(q,c));
  n=vec3(dot(n,a.xyz),dot(n,b.xyz),dot(n,c.xyz));
  #else
  #ifdef POWERLINE
  followLine(p,n);
  #endif
  #endif
}`,lo=18,oa=[[4.96,0,7,27,-144,9,19,6,.04],[3.45,114,0,51,-20,131,30,-7,0],[4.34,141,0,80,-16,131,34,-5,.35],[5.69,0,-58,57,-139,15,18,7,.86],[6.14,0,66,45,-139,15,18,4,1.16],[7.44,0,24,35,-112,-39,21,-8,2.23],[8.27,0,-40,58,-106,-40,21,-6,2.78]],{sin:He,cos:nt,exp:ta,PI:vi}=Math,$=(e,t,o)=>(o=Math.max(0,Math.min(1,(o-e)/(t-e))),o*o*(3-2*o)),No=(e,t)=>ta(-e*e/(t*t));function aa(e,t){return $(0,.93,t-oa[e][8])*(1-$(lo-1,lo,t))}function Bi(e,t,o,a){let[l,r,i,m,B,n,f,c]=oa[e],p=t-l,s=Math.hypot(p,2.1),x=r+B*p,g=i+n*p,v=m+f*(s-2.1),w=(c*No(p,2.7)+1.4*He(1.56*p+e))*vi/180,d=Math.atan2(f*p/s,Math.hypot(B,n)),h=Math.atan2(n,B),A=aa(e,t)*(1-$(815,1120,Math.hypot(x,g,v))),b=He(h)*nt(d),z=He(d),Q=-nt(h)*nt(d),y=nt(h)*nt(w)-He(h)*He(d)*He(w),u=nt(d)*He(w),C=He(h)*nt(w)+nt(h)*He(d)*He(w);return o.set([A*y,A*(Q*u-z*C),-A*b,g,A*u,A*(b*C-Q*y),-A*z,v,A*C,A*(z*y-b*u),-A*Q,-x],a),o[a+15]=A<1e-4?1:0,[g,v,-x]}function wi(e){let t=e.bytes,o=e.off,a=t.getUint16(o,!0),l=t.getUint8(o+2);o+=4;let r=()=>(o+=4,t.getFloat32(o-4,!0)),i=r(),m=r(),B=Array.from({length:l},r),n=Array.from({length:l},r),f=l===4?[r(),r(),r()]:null,c=new Float32Array(a*l);for(let p=0;p<l;p++){let s=0;for(let x=0;x<a;x++)s=s+t.getUint16(o,!0)&65535,o+=2,c[x*l+p]=B[p]+n[p]*s}return e.off=o,{N:a,size:l,start:i,hz:m,axis:f,frames:c,last:-1}}function xi(e,t){if(e.N<3)return;let o=e.size,a=e.N-1,l=a*o,r=e.frames,i=Math.min(a,Math.ceil(e.hz*.193)),m=l-i*o,B=e.hz/i,n=(r[l]-r[m])*B,f=(r[l+1]-r[m+1])*B,c=(r[l+2]-r[m+2])*B;if(n*n+f*f+c*c<.0056)return;let p=r[l],s=r[l+1],x=r[l+2],g=s>18?-6:t(-x,p),v=s>15||f>4.8||s>g+8&&f>=0,w=v?Math.min(8,Math.max(2.18,(186-s)/Math.max(10,f))):2.41,d=e.start+a/e.hz,h=3.73,A=v?0:t(-x-c/h,p+n/h),b=Number.isFinite(A)?A:g,z=Number.isFinite(b)?Math.min(s+.021,b+.024):s;e.drift={vx:n,vy:f,vz:c,end:d,life:w,airborne:v,speed:h,land:z}}function bi(e,t,o,a){let l=e.size,r=Math.min(e.N-1,Math.max(0,(t-e.start)*e.hz)),i=e.drift,m=i?Math.min(i.life,Math.max(0,t-i.end)):0;if(r+m===e.last)return;e.last=r+m,o[a+15]=0;let B=Math.floor(r),n=B*l,f=Math.min(B+1,e.N-1)*l,c=r-B,p=1-c,s=e.frames,x,g,v,w;if(e.axis){let d=(p*s[n+3]+c*s[f+3])*.5,h=He(d);x=h*e.axis[0],g=h*e.axis[1],v=h*e.axis[2],w=nt(d)}else{x=p*s[n+3]+c*s[f+3],g=p*s[n+4]+c*s[f+4],v=p*s[n+5]+c*s[f+5],w=p*s[n+6]+c*s[f+6];let d=1/Math.sqrt(x*x+g*g+v*v+w*w);x*=d,g*=d,v*=d,w*=d}if(o[a]=1-2*(g*g+v*v),o[a+1]=2*(x*g-v*w),o[a+2]=2*(x*v+g*w),o[a+3]=s[n]*p+s[f]*c,o[a+4]=2*(x*g+v*w),o[a+5]=1-2*(x*x+v*v),o[a+6]=2*(g*v-x*w),o[a+7]=s[n+1]*p+s[f+1]*c,o[a+8]=2*(x*v-g*w),o[a+9]=2*(g*v+x*w),o[a+10]=1-2*(x*x+g*g),o[a+11]=s[n+2]*p+s[f+2]*c,o[a+13]=r<1.2&&(o[a+3]-s[0])**2+(o[a+7]-s[1])**2+(o[a+11]-s[2])**2<3e-7?1:0,m>0){let d=m,{vx:h,vy:A,vz:b,airborne:z,life:Q,speed:y,land:u}=i;if(z){let C=1-$(.38*Q,Q,d);o[a+3]+=h*d+1.314*d*d,o[a+7]+=A*d+.843*d*d,o[a+11]+=b*d+.411*d*d;let E=d*(.91+He(a*31)*.78),P=nt(E),L=He(E);for(let k=a;k<a+3;k++){let I=o[k],T=o[k+8];o[k]=(I*P+T*L)*C,o[k+4]*=C,o[k+8]=(T*P-I*L)*C}C<1e-4&&(o[a+15]=1)}else{let C=(1-ta(-y*d))/y;o[a+3]+=h*C,o[a+11]+=b*C;let E=o[a+7]-u,P=Math.max(.001,(A+Math.sqrt(Math.max(0,A*A+19.62*Math.max(0,E))))/9.81);d<P?E+=A*d-4.905*d*d:E=.027*Math.abs(He(14*(d-P)))*ta(-6.51*(d-P)),o[a+7]=u+E*(1-$(Q*.79,Q,d))}}}async function Nr(e,t,o){let a=e.meta.count,l=new Float32Array(Math.ceil((a+7)/256)*4096),r=new tt.DataTexture(l,1024,l.length/4096,tt.RGBAFormat,tt.FloatType);r.minFilter=r.magFilter=tt.NearestFilter,r.generateMipmaps=!1;for(let s of e.meta.groups){let x=fo(e,s,!0);if(s[0]==="steel"&&e.meta.ambient6){let g=e.meta.ambient6;if(g!==x.attributes.position.count*3)throw Error("Missing rail light probes");x.setAttribute("staticRGB",new tt.BufferAttribute(new Uint8Array(e.bytes.buffer,e.bytes.byteLength-g,g),3,!0))}t(s[0],x,r)}let i=Array.from({length:a},()=>wi(e));for(let s of i)xi(s,o);if(e.off+=e.meta.ambient6||0,e.off!==e.bytes.byteLength)throw Error("Motion buffer mismatch");let{freeze:m,release:B}=e.meta,n=[],f=mr(e.meta.chips,o),c=-1,p=null;return{table:l,total:a,planes:n,release:B,bends:m,stones:f.stones,advance(s,x){if(!(c===s&&p===x)){if(s!==c){if(f.prepare(l),s<25||c<25)for(let g=0;g<a;g++)bi(i[g],Math.min(25,s),l,g*16);f.regrade(l,s);for(let[g,v,w]of m){let d=s-v;if(l[g*16+12]=(.28*$(-.5,-.21,d)+.72*$(-.28,.017,d)-.119*$(.018,.147,d)+.041*$(.149,.28,d))/.922,w===1&&d>.26){let h=g*1.3186,A=.179*l[g*16+3]-.088*l[g*16+11]+s*1.644,b=.57+.28*He(A)+.15*nt(.61*A+h),z=.068*He(d*5.31+h)+.037*nt(d*9.7+h*1.31)+.014*He(d*21.49);l[g*16+12]+=$(.26,1.65,d)*b*z}}}if(p!==x)for(let g=0;g<oa.length;g++)n[g]=Bi(g,x,l,16*(a+g));c=s,p=x,r.needsUpdate=!0}}}}function ra(e,t){let o=e,a=(r,i)=>$(r-.052,r,o)*(1-$(r+i,r+i+.083,o)),l=1+$(.43,4.1,o)*(.069*He(12.1*o+t)+.079*nt(o*17.72+t*1.89));return l*=1-.81*a(1.81,.105)-.63*a(3.69,.091),t?l*=(1-.88*a(1.34,.09)-.93*a(3.96,.29)-.84*a(4.9,.19))*(1-$(5.51,5.75,o)):l*=(1-.83*a(2.74,.128)-.97*a(4.22,.37)-.73*a(5.76,.21)-.91*a(7.05,.26))*(1-.97*$(8.33,8.51,o)),Math.max(0,l+(t?.79*a(6.07,.117)+.32*a(6.5,.111):.65*a(8.97,.088)+.32*a(10.52,.15)))}var Gr=e=>.52*No(e-1.82,.21)+No(e-3.72,.31)+.72*No(e-5.64,.34)+.89*No(e-8.35,.33);var vo=(e,t,o)=>Math.max(t,Math.min(o,e));function Bo(e,t){if(e>32.71&&e<45.47&&t>5.68&&t<16.38){let o=t-7.38,a=e-43.41,l=(.213*o-.257*a)/(.213*.213+.257*.257),r=(-.257*o-.213*a)/.333793;if(l>=-3.51&&l<=36.544&&Math.abs(r)<.693)return-5.761-.188*(vo(l,0,16)+vo(l-19,0,17))}else if(e>107.46&&e<116.16&&t>-20.1&&t<-6.895){let o=t+7.98,a=e-108.15,l=(-.198*o+.29*a)/(.198*.198+.29*.29),r=(.29*o+.198*a)/.35115;if(l>-.27&&l<=17.506&&Math.abs(r)<.694)return-6.508+.182*vo(l,0,18);if(t<=-14.352&&e>112.139&&e<115.857)return-2.451;if(t<=-12.947&&t>-14.352&&e>113.27&&e<114.73)return-3.232+.19525*vo((-12.947-t)/.35125+.45,0,4);if(l>=17.5&&e<=114.729&&t>=-12.947&&e>112.826&&t<-10.86-.657*(e-113.633)&&e>112.804+.481*(-12.021-t))return-3.232+Math.min(0,(l-18)*.182)+.19525*vo((-12.947-t)/.35125+.45,0,.45)}return-1/0}function Ur(e,t,o,a){if(a===void 0||!(e>32&&e<46&&t>5.45&&t<17||e>107&&e<117&&t>-21&&t<-6.4))return!1;let l=Bo(e,t),r=Bo(o,a);if(l===r)return!1;if(Number.isFinite(l)&&Number.isFinite(r))return Math.abs(l-r)>.262;let i=l>r?t:a,m=l>r?e:o;if(m<47){let B=(.213*(i-7.38)-.257*(m-43.41))/.111418;return B>-2.69&&B<35.96}return m>108.468}function qr(e,t){if(t>2&&t<29.9&&e>31.5&&e<47.13){let o=(a,l,r,i)=>{let m=vo(((t-a)*(r-a)+(e-l)*(i-l))/((a-r)**2+(l-i)**2),0,1);return Math.hypot(t-a-(r-a)*m,e-l-(i-l)*m)};return Math.min(o(3.78,43.01,5.31,44.88),o(5.31,44.88,6.74,44.18),o(14.91,34.31,15.986,33.876),o(15.986,33.876,16.67,39.03),o(16.67,39.03,27.95,39.76),o(27.95,39.76,28.07,45.98),o(28.07,45.98,26.9,45.98))}return e>106.44&&e<109.21&&t>-9&&t<-5.7?Math.hypot((e-107.7)*1.24,(t+7.21)*.683):9}function Vr(e,t){let o=new Map;for(let[a,l]of t){let r=atob(l);for(let i=0;i<r.length;i+=6){let m=r.charCodeAt(i)+256*r.charCodeAt(i+1),B=r.charCodeAt(i+2)+256*r.charCodeAt(i+3),n=r.charCodeAt(i+4),f=r.charCodeAt(i+5);for(let c=0;c<f;c++)for(let p=0;p<n;p++)o.set((B+c)*e+m+p,a)}}return o}var Ai=Vr(881,[[1,"WgAVAAEBYgAVAAEBfwAVAAEB9QAVAAIB/AAVAAIBWgAWAAIBYQAWAAIBfwAWAAIBhgAWAAICtwAWAAICvgAWAAIC9QAWAAMB+wAWAAMBWgAXAAMFYAAXAAMCfwAXAAMF9QAXAAQP+gAXAAQPhQAYAAMEtwAYAAMEvQAYAAMEXwAZAAQDWgAcAAkEfwAcAAkEtwAcAAkOPAEfAAkBUwAgABcDeAAgABcHsAAgAAEJ7wAgAAIIJgEgAAIDPAEgAAoBPAEhAAsBPAEiAAwDUwAjABYBJwEjAAECVAAkABUBVQAlABMBPAElAAsCVgAmABAB9QAmAAkFeQAnABYBPAEnAAoBeQAoABUB8AAoAAECLAEoABkB1QIoAAIGEgMoAAE1ewApABIBsgAqABMB1QIuAAEB1QIvAAIFfwE0AAEF1QI0AAECggE7ABEBhgE8AP8BhQI8AD0BiAE9AP8BhwI9ADoBsQE+AAYBIgI+AAYBmAI+AAYBKANJAAoFKANOAAkBiAFPAAYBKANPAAoChgFQAAoBggFRAA8BJwNRAAwGfwFUAAEFJANWAAEB1QJXAAEJJANXAAIBKANXAAoCJANYAAMFKQNZAAgBJANdAAQBJANeAAMCHQNgAAkBHgNhAAcBrABmABEBqgBnABUBqgBoABYBqQBpABcBqQBqABgDsABtAAkEsABxAAMEtgBxAAMDtwB0AAICHgN0AAcBsAB1AAICHQN1AAkBuAB2AAEBJAN2AAMGEgN6AAEREQOLAAIBEAOMAAMCDwOOAAQDEQORAAJQ1gCdAAQBIQCeABABNQCeAAQBfgCeAAQB1QCeAAcB7QCeAAYB1QLhAD4QMgPsAAEGMgNeAQEG1QK+ARkB9gK+ASoB1wK/ARcB9gK/ARAB2QLAARUB9wLAAQ0B3wLBAQ4B+ALBAQoB5gLCAQYB+QLCAQcB+gLDAQQB+wLEAQEB1gL/AQEB1QIAAgIB"]]),Hr=Vr(1201,[[1,"oAITAAEBnwIUAAECngIWAAECrAIZAAEBqwIbAAEBqQIfAAEBqAIhAAEBoQIvAAEBoAIxAAEBnwIzAAEBngI1AAEBnQI3AAEBigI+AAEBiQI/AAIBiQJAAAEBiAJBAAIBiAJCAAEClgJEAAEClQJGAAEBlAJIAAEBAgNOAAEBAQNQAAEBjwJRAAEBjgJTAAEB/gJVAAEB/AJZAAEBigJaAAEB+wJbAAEBiQJcAAEB9wJiAAEBhQJjAAEB9gJkAAEBhAJlAAEBcgJpAAIBcgJqAAEBcQJrAAIB8gJrAAEBcQJsAAEBgAJsAAEBcAJtAAECfwJuAAEBfgJwAAEB7gJyAAEB7QJ0AAEBewJ1AAEB6QJ7AAEBdwJ8AAEBdgJ+AAEB5wJ+AAEB5gKAAAEB9QKAAAEC5QKCAAEB9AKCAAEC5AKEAAEB8wKEAAEBcgKFAAEB8gKFAAIB4AKLAAEBbgKMAAEB3wKNAAEBbQKOAAEBWwKTAAEBWgKUAAIB2wKUAAEBWgKVAAEBaQKVAAEBWQKWAAIB2gKWAAEBWQKXAAEBaAKXAAEBZwKZAAEBZgKbAAEB1gKdAAEB1QKfAAEBYwKgAAEBYgKiAAEB0QKmAAEB0AKnAAECzwKqAAEB3gKqAAEBXQKrAAEB3QKrAAIBzgKsAAEB3QKsAAEBXAKtAAEB3AKtAAIB3AKuAAEB2wKvAAEBxwK5AAEBxgK7AAEBVAK8AAEBxQK9AAEBRAK+AAEBUwK+AAEBQwK/AAIBxAK/AAEBQwLAAAEBUgLAAAEBQgLBAAIBwwLBAAEBQgLCAAEBUQLCAAEBUALEAAECTwLGAAEBvALPAAEBuwLRAAEBSQLSAAEBugLTAAEByQLTAAEBSALUAAEByALUAAIByALVAAECxwLXAAEBLwLqAAEBLgLrAAIBLgLsAAECPALvAAEBqAL7AAECtgL+AAECtQIAAQECHwIUAQECHgIWAQEDLAIaAQEBqQIlAQECqAIoAQECFAJAAQEDoQJOAQEElAKAAQcBpgKfAQYBpAKgAQgCowKiAQkEpAKmAQgBpQKnAQcBpgKoAQYBqgKpAQIBpwLFAQUBpgLGAQYBpALHAQgCowLJAQkCogLLAQoDowLOAQkCpALQAQgBJQPxAgYBIwPyAgoBIgPzAgwBIgP0Ag0BIQP1Ag4BIQP2Ag8FIQP7Ag4BIgP8Ag0BIgP9AgwBIwP+AgoBJQP/AgcBJwMAAwMB7wEsAwEB7gEuAwEC7QEwAwEC7AEyAwEC6wE0AwIB6wE1AwEB6gE2AwIC6QE4AwIC6AE6AwID5QE9AwQB5AE+AwUB4wE/AwYB4wFAAwUC4gFCAwUD4wFFAwMC4wFHAwIC4gFJAwMB4gFKAwIC4QFMAwMB4QFNAwIB4AFOAwMB4AFPAwIC3wFRAwMB3wFSAwIC3wFUAwEB3gFVAwIC3gFXAwEB3QFYAwIB3QFZAwED3AFcAwED2wFfAwEC2gFjAwEB1wFoAwIB1gFpAwIC1QFrAwID1QFuAwED2QF0AwcBUQKAAwcBTQKFAwEBWwKHAwECWgKJAwECPgKvAwEBuQHQAwcBswHUAwEDMgLaAwEBqwH/AwEDqQEuBAEBOAIvBAECPAJWBAECLgJaBAEBrgJtBAcBrQJuBAoBrAJvBAsBqwJwBA0BqgJxBA8HqwJ4BA0BrAJ5BAsBrQJ6BAoBrgJ7BAcBRgKABAECRwKCBAEDuAGDBAECOQKGBAEBVAKpBAECxQGqBAEB1AGqBAEBVQKrBAECxgGsBAECxwGuBAECRwKuBAEBSwK0BAcBKgHEBA8BKwHFBA0B5QHSBAEB1wHUBAECdAPUBAYBcwPVBAgB1wHWBAIBcwPWBAkB2AHXBAECcgPXBAoB9gDYBAIBVAHYBAEBcQPYBAwB9ADZBAcBUQHZBAcB2QHZBAEBcAPZBA0B8wDaBAkBUAHaBAkBbwPaBA0B8gDbBAoBTwHbBAsBbgPbBA4B8QDcBAwFTgHcBAwC3gHcBAcBbQPcBA4BkQPcBAIBbQPdBA0BkgPdBAIBTgHeBA0CbAPeBA0BkgPeBAMBawPfBA4BkwPfBAMBTgHgBAwBagPgBA4BkwPgBAQB8gDhBAsBTwHhBAsBaQPhBA4BlAPhBAMB8gDiBAoBTwHiBAoBaAPiBA4BlQPiBAIB8wDjBAgBUAHjBAgBZwPjBA4B9QDkBAQBUgHkBAUBZgPkBA8BiAPkBAUBkAPkBAIBZQPlBA8BhwPlBAsBkwDmBMMBZQPmBA4BhgPmBA0BkgDnBMUBZAPnBA4BhQPnBA4BjwDoBMkBYwPoBA4BhAPoBA4CYgPpBA4BYQPqBA8BgwPqBA4BXQHrBAEBXwPrBBABggPrBA4BXQHsBAIBXgPsBBABgQPsBA8BXQHtBAMCXQPtBBABgAPtBA8BXQPuBA8BfwPuBA8BXQHvBAQEXAPvBA8CfwPvBA4BfgPwBA4BWwPxBA8BfQPxBA4BWwPyBA4BfAPyBA4BXQHzBAYDWgPzBA4BewPzBA8BWQP0BA4BegP0BA8BWAP1BA4BegP1BA4BXQH2BAc5VwP2BA8BeQP2BA4BVgP3BA8BeAP3BA4B6wD4BAE1AAH4BAEzVgP4BA4BdwP4BA8BVQP5BA4BdgP5BA8BVAP6BA4BdQP6BA8BUwP7BA4BdQP7BA4BUgP8BA8BdAP8BA4BUQP9BA8BcwP9BA4BUAP+BA8BcgP+BA8BUAP/BA4BcQP/BA8BTwMABQ4BcAMABQ8BTgMBBQ4BcAMBBQ4BTQMCBQ8BbwMCBQ4BTAMDBQ8BbgMDBQ4BTAMEBQ4BbQMEBQ8BSwMFBQ4BbAMFBQ8BSgMGBQ4BbAMGBQ4BSQMHBQ8BawMHBQ4BSAMIBQ8BagMIBQ4BIAEJBQ8BSAMJBQ4BaQMJBQ4BHwEKBREBRwMKBQ4BaAMKBQ8BHwELBRIBRgMLBQ4BZwMLBQ8BHgEMBRMGRQMMBQ4BZwMMBQ4BRAMNBQ8BZgMNBQ4BQwMOBQ8BZQMOBQ4BQQMPBRABZAMPBQ4BQAMQBRABYwMQBQ8BPwMRBRABYgMRBQ8BPwMSBQ8CYgMSBQ4BFAETBQgBYQMTBQ4BEgEUBQoCPgMUBQ8BYAMUBQ4BPgMVBQ4BXwMVBQ8BEQEWBQsLPQMWBQ4BXgMWBQ8BPAMXBQ4BXQMXBQ8BOwMYBQ4BXQMYBQ4BOgMZBQ8BXAMZBQ4BOQMaBQ8BWwMaBQ4BOQMbBQ4BWgMbBQ4BOAMcBQ4BWQMcBQ8BNwMdBQ4BWAMdBQ8BNgMeBQ4BWAMeBQ4BNQMfBQ8BVwMfBQ4BBQEgBQsBNAMgBQ8BVgMgBQ4BAwEhBRkCNAMhBQ4BVQMhBQ8BMwMiBQ4BVAMiBQ8BAgEjBRoNMgMjBQ4BUwMjBQ8BMQMkBQ4BUwMkBQ4BMAMlBQ8BUgMlBQ4BLwMmBQ8BUQMmBQ4BLgMnBQ8BUAMnBQ8BLgMoBQ4BTwMoBQ8BLQMpBQ4BTwMpBQ4BLAMqBQ8BTgMqBQ4BKwMrBQ8BTQMrBQ4BKwMsBQ4BTAMsBQ4BKgMtBQ4BSwMtBQ8BKQMuBQ4BSgMuBQ8BXQEvBQYDKAMvBQ4BSgMvBQ4BAwEwBRkCJwMwBQ8BSQMwBQ4BJgMxBQ8BSAMxBQ4BBQEyBQsBEQEyBQsJXQEyBQQBJgMyBQ4BRwMyBQ4BXQEzBQEBIwMzBRABRgMzBQ8BXQE0BQIBIgM0BRABRQM0BQ8BXQE1BQMCIQM1BRACRQM1BQ4ByAE2BQQBRAM2BQ4BXQE3BQQDugE3BR8BIQM3BQ8BQwM3BQ4BtAE4BSoBIQM4BQ4BQgM4BQ4BrgE5BQ4B1wE5BQgB4QE5BQECIAM5BQ4BQQM5BQ8BXQE6BQMCqQE6BQwB3QE6BQMBHwM6BQ4BQAM6BQ8BEgE7BQoBpAE7BQwB3gE7BQUDHgM7BQ4BQAM7BQ4BEgE8BRUBXQE8BQIBcQE8BQgBngE8BQ0BHQM8BQ8BPwM8BQ4BFAE9BREBMQE9BQEBXQE9BQEEcAE9BRABlgE9BQ8BHAM9BQ8BPgM9BQ4BMAE+BQICcAE+BQIBdwE+BSkB3gE+BQIB4gE+BQEBHAM+BQ4BPQM+BQ4BbwE/BQMFfQE/BRwBvAE/BRsB3gE/BQEBGwM/BQ4BPAM/BQ8BLwFABQMCtQFABSkBGgNABQ4BOwNABQ8BsAFBBQ8B1AFBBQkBGQNBBQ4BOwNBBQ4BMAFCBQIDqgFCBQ0BGANCBQ8BOgNCBQ4BnABDBQIBpQFDBQwBFwNDBQ8BOQNDBQ4BnABEBQMBcAFEBQcBoAFEBQwBFwNEBQ4BOANEBQ8BnABFBQQNMQFFBQEBcQFFBQ0BmQFFBQ4BFgNFBQ4BNwNFBQ8BdQFGBSwBFQNGBQ4BNgNGBQ8BfAFHBR8BFANHBQ4BNgNHBQ4BNgFIBQIBiQFIBQUBEwNIBQ8BNQNIBQ4BEgNJBQ8BNANJBQ4BEgNKBQ4BMwNKBQ8BEQNLBQ4BMgNLBQ8BEANMBQ4BMQNMBQ8BDgNNBQ8BMQNNBQ4BDANOBREBMANOBQ4BDANPBRABLwNPBQ4BDANQBQ8BLgNQBQ8BCwNRBQ8BLQNRBQ8BnABSBQUOCwNSBQ4BLQNSBQ4BCgNTBQ8BLANTBQ4BCQNUBQ8BKwNUBQ4BCQNVBQ4BKgNVBQ4BCANWBQ4BKQNWBQ8BBwNXBQ4BKANXBQ8BBgNYBQ4BKANYBQ4BBQNZBQ8BJwNZBQ4BBANaBQ8BJgNaBQ4BwgFbBQEByAFbBQMB0QFbBQIBBANbBQ4BJQNbBQ4BugFcBQEBvwFcBQQBxgFcBQUBzgFcBQUB1wFcBQQB4QFcBQIBAwNcBQ4BJANcBQ8BuAFdBQMBvQFdBQYDxQFdBQYCzAFdBQcD1AFdBQcB3QFdBQYBAgNdBQ4BIwNdBQ8BsgFeBQEBtgFeBQUB1AFeBQ8CAQNeBQ4BIwNeBQ4BrwNeBcMBsAFfBQMBtQFfBQYFxAFfBQcCAANfBQ8BIgNfBQ4BrgNfBcUBXQFgBQEHqQFgBQIBrwFgBQQCvAFgBQcCzAFgBQYC1AFgBQYC2wFgBQgB/wJgBQ8BIQNgBQ4BqwNgBckBogFhBQIBpwFhBQUDxAFhBQYB2wFhBQcC/wJhBQ4BIANhBQ4BmwFiBQEBoAFiBQQBrgFiBQUDvAFiBQYBxAFiBQUBzAFiBQUB0wFiBQYB/gJiBQ4BHwNiBQ8BmQFjBQMFnwFjBQUEvAFjBQUBxAFjBQMB0wFjBQUB2wFjBQYB/QJjBQ4BHgNjBQ8BeQRjBQEBpwFkBQQDtQFkBQUB2wFkBQQB/AJkBQ4BHgNkBQ4BeQRkBQIBrgFlBQQBtQFlBQMB+wJlBQ8BHQNlBQ4BeQRlBQMCvABmBQEHTAFmBQEBrgFmBQMB+wJmBQ4BHANmBQ4BSwFnBQIBnwFnBQQBpwFnBQMB+gJnBQ4BGwNnBQ8BeQRnBQQESgFoBQMGXQFoBQEDmQFoBQIBnwFoBQMBpwFoBQEB+QJoBQ4BGgNoBQ8BmQFpBQEBoAFpBQEB+AJpBQ4BGQNpBQ8B+AJqBQ0BGQNqBQ4BXQFrBQIQ9wJrBQ4BGANrBQ4BeQRrBQYD9QJsBQ8BFwNsBQ4B9QJtBQ4BFgNtBQ8BSwFuBQIB9QJuBQ0BFQNuBQ8BeQRuBQc59AJvBQ0BFANvBQ8B8wJwBQ0BFANwBQ4B8AJxBRABEwNxBQ4BswByBQIB7wJyBRABEgNyBQ4B7gJzBRABEQNzBQ8B7gJ0BQ8BEAN0BQ8B7gJ1BQ4CEAN1BQ4BDwN2BQ4B7QJ3BQ4BDgN3BQ4B7AJ4BQ4BDQN4BQ4B6wJ5BQ4BDAN5BQ8B6wJ6BQ0BCwN6BQ8BXQF7BQEC6gJ7BQ0BCwN7BQ4B6QJ8BQ4BCgN8BQ4B6AJ9BQ4BCQN9BQ4BuAN9BRAB1gN9BRUBZgR9BQMB5wJ+BQ4BCAN+BQ4BuAN+BREB1AN+BRgCZQR+BQQC5gJ/BQ4BBwN/BQ8BuAN/BRIo5gKABQ0BBgOABQ8B0wOABRomZASABQUU5QKBBQ0BBgOBBQ4B5AKCBQ4BBQOCBQ4B4wKDBQ4BBAODBQ4BBASDBQkB4gKEBQ4BAwOEBQ4BBASEBQsCnACFBQUI4gKFBQ0BAgOFBQ8B4QKGBQ0BAQOGBQ8BBASGBQwM4AKHBQ0BAQOHBQ4B3wKIBQ4BAAOIBQ4B3gKJBQ4B/wKJBQ4B3QKKBQ4B/gKKBQ8B3QKLBQ0B/QKLBQ8BMASLBREB3AKMBQ0B/AKMBQ8BLgSMBRUCnACNBQQC2wKNBQ0B/AKNBQ4BHgGOBQEH2gKOBQ4B+wKOBQ4BLQSOBRclnACPBQMB2QKPBQ4B+gKPBQ4B2AKQBQ4B+QKQBQ8B2AKRBQ0B+AKRBQ8B1wKSBQ0B9wKSBQ8BBASSBQsC1gKTBQ0B9wKTBQ4B1QKUBQ4B9gKUBQ4BBASUBQoBZQSUBQQCnACVBT0B5gCVBR0BHgGVBQwB1AKVBQ4B9QKVBQ4BBASVBQcBnACWBT8C5ACWBR8BHgGWBQ4C0wKWBQ4B9AKWBQ8BZgSWBQMB4wCXBSAB0wKXBQ0B8wKXBQ8BZwSXBQIB0gKYBQ0B8wKYBQ4B4gCZBQEC0QKZBQ4B8gKZBQ4BpwOZBQEB0QKaBQ0B8QKaBQ4BpQOaBQMB3gCbBQEJ4QCbBQIK0QKbBQwB8AKbBQ4BpAObBQQD0QKcBQsB7wKcBQ8B0QKdBQoB7gKdBQ8B0QKeBQkB7gKeBQ4BowOeBQUD0gKfBQgB7QKfBQ4B0wKgBQUB7AKgBQ4B6wKhBQ4BpAOhBQQC6gKiBQ8B6QKjBQ8BpQOjBQMB6QKkBQ4BpgOkBQIB4gClBQEC6AKlBQ4B5wKmBQ4B1AOmBRgCnACnBUAB4wCnBUoB5gKnBQ4BuAOnBREBeQSnBQYDnACoBT8B4wCoBUkB5QKoBQ8BuAOoBRAB1gOoBRUBnACpBT4B5ACpBUcB5QKpBQ4B5AKqBQ4BeQSqBQQB5AKrBQ0BeQSrBQEBSwGsBQIB5AKsBQwBeQSsBQIBSgGtBQMG5AKtBQsBeQStBQMC5QKuBQoB5QKvBQkBeQSvBQQDRAKwBQcB5gKwBQcB6gKxBQIBYwSxBQYBXQSyBQwBeQSyBQMCSwGzBQIBLgSzBRUCVgSzBRMBTAG0BQEBTwS0BRoBeQS0BQIBMAS1BREBTQS1BRwBeQS1BQEETAS2BR0CQAK3BQECSwS4BR4CQQK5BQECuAO5BQsBuAO6BQwBTAS6BR0CxAC7BREBXQG7BQEBuAO7BQ0BXQG8BQMCuAO8BQ4MTAS8BRcBTQS9BQ8B1wC+BQElXQG+BQQETgS+BQgBXQHCBQMCXQHEBQQBXQHFBQYDXQHIBQc5uAPIBQ0CuAPKBQwBuAPLBQkBswDQBQ0BsgDRBQ8BsQDSBRACsADUBRELeQTYBQEHLwHdBQkBGQHeBQElLwHeBQwBsQDfBRACLwHfBQ0CsgDhBQ8BLwHhBQ4LTQLiBQEDTgLmBQEBeQTnBQELLwHsBQ0CLwHuBQwBnADvBQIBLwHvBQkBnADwBQQCLwHwBQETnADyBQUiaATzBQEBuAP0BQEBZgT0BQMBuAP1BQICZQT1BQQCuAP3BQMUZAT3BQUUSwH7BQIBQQH8BQwBQAH9BQ0BPwH+BQ4BXQEBBgYDAgQCBi8BAAQDBjMCXQEEBgQB/wMFBjULuAMLBgICZQQLBgQCVQINBgEFuAMNBgEBZgQNBgMB+gMTBgEJ/gMTBgEJZwQXBgIB7wAYBgEJZgQYBgMBZQQZBgQBZAQaBgUVuAMfBgMFIgQfBikIXQEjBgEBXQEkBgMCuAMkBgsBuAMlBg0BXQEmBgQEuAMmBg4OIwQnBicBJAQoBiQBXQEqBgMCXQEsBgIBZQQvBgQBjwAwBssBZgQwBgMBkAAxBskBZwQxBgIBkQAyBscBkgAzBsUB4AMzBhEBeQQzBgEBkwA0BhIBwAA0BkkBRAE0BhIBuAM0Bg0B3gM0BhUCeQQ0BgMCkwA1BhEB8QA1BgcBRgE1BhABuAM1BgwBkwA2BgsBSwE2BgsBuAM2BgoB3QM2BhcleQQ2BgQElAA3BgkBTAE3BgkBlQA4BgcBTQE4BgcBVgI4BgEElgA5BgUBTgE5BgUBeQQ6BgMCeQQ8BgQBeQQ9BgYDeQRABgc5kANNBgcBjwNOBgoBjgNPBgsBjQNQBg0BjQNRBg4BjANSBg8GOARTBhEBNgRUBhUCNQRWBhclpgNXBgIBjQNYBg0BpQNYBgMBjgNZBgsBpANZBgQCjwNaBgoBkANbBgcBowNbBgUE3gNbBhUC4ANdBhEBpANfBgQCpQNhBgMBTgJiBgEBpwNiBgEBTQJkBgEDvwNkBhQBvQNlBhcBvANmBhkCvANoBhokaARpBgEBuANqBgEBZgRqBgMBuANrBgICZQRrBgQCuANtBgMUZARtBgUUeQR5BgYDNgR7BhUCeQR8BgQBOAR9BhEBuAOBBgICZQSBBgQCuAODBgEBZgSDBgMBwAKMBgcBvAOMBhkCPQKOBgEBvQOOBhgBPAKPBgECvgOPBhYBvAKQBgECOwKRBgIBOwKSBgECSgKSBgEBygKSBgEDSQKVBgEByQKVBgECyAKXBgEBeQSbBgEBeQScBgMCeQSeBgQEeQSiBgMCeQSkBgIBqwOoBssBrgOpBsUBrwOqBsMBrQKvBgEBOwKwBgEBrAKxBgEBOgKyBgEBOQK0BgEBJwK5BgEBJgK6BgIBpwK6BgEBJgK7BgEBJQK8BgIBpgK8BgEBtQK8BgEBJQK9BgECNAK9BgEBtAK9BgIBpQK+BgEBtAK+BgEBMwK/BgECswK/BgIBswLABgEBMgLBBgEBsgLBBgIBoALHBgEBLgLIBgEBnwLJBgEBLQLKBgEBmwLQBgEBKQLRBgEBmgLSBgEBKALTBgEBlgLZBgEBJALaBgEBlQLbBgEBIwLcBgEBkQLiBgEBHwLjBgEBkALjBgECEALkBgEBDwLlBgEBHgLlBgEBjwLlBgEBDgLmBgEBngLmBgEBDQLnBgIBnQLnBgECDQLoBgECnALpBgIBnALqBgEBGwLrBgEBjALrBgEBmwLrBgEBGgLtBgEBiwLtBgEBGQLuBgEBigLvBgEBGALwBgEBhQL4BgEBhAL6BgEBEgL7BgEBgwL8BgEBEQL9BgEBEAL/BgEBegINBwEBeQIPBwEBiAIPBwEC+AERBwEBhwIRBwEC9wESBwEChgITBwEC9gEUBwEChQIVBwEBBAIXBwEBAwIZBwEBdAIaBwEBZwI4BwECdgI5BwEBdQI7BwEC5QE9BwECdAI9BwEC5AE/BwED8gFDBwEB6AFIBwcBagJiBwEEaAKKBwEE5AGkBwcB4AGsBwEC4QGvBwEBcQKyBwEBcgK0BwECZAK3BwEBcwK3BwEB/AHNBwEB/QHPBwEBbwLQBwEB/gHRBwEBcALSBwEB/wHTBwEBAALUBwEC8gHWBwECcgLWBwEBAQLXBwEB8gHYBwIBcwLYBwEB8wHZBwEBAgLZBwEB8wHaBwIBdALaBwEB9AHbBwEBdQLcBwEBhALcBwEBhQLdBwEChgLfBwECeALiBwEBCALkBwEBegLlBwEBCQLmBwEBewLnBwEBDALrBwEBDQLtBwEBfwLuBwEBgALwBwEBEALyBwEBEQL0BwEBgwL1BwEBFAL5BwEBhgL6BwEBhwL8BwEBFwL+BwEBGAL/BwEBiQL/BwEBCgIBCAECigIBCAEBCgIDCAIBGgIDCAEBCwIECAIBjAIECAEBDAIFCAEBnAIFCAEBOQMFCAcBDAIGCAIBjQIGCAEBnAIGCAIBOAMGCAoBnQIHCAEBNwMHCAsBHQIICAEBnQIICAIBNgMICA0BjwIJCAEBngIJCAEBNQMJCA8HkAILCAECIAINCAEBkQINCAEBIQIPCAEBkwIQCAEBNgMQCA0BNwMRCAsBIwISCAEBOAMSCAkBOQMTCAcBJAIUCAEBlgIVCAEBJgIXCAEBJwIZCAEBmQIaCAEBKQIcCAEBKgIeCAEBnAIfCAEBLQIjCAEBnwIkCAEBoAImCAEBMAIoCAEBMQIpCAECMgIrCAEBowIrCAEBJAItCAECpAItCAEBtAIuCAEBJAIvCAIBtAIvCAIBJQIwCAEBtQIwCAEBJgIxCAEBNQIxCAEBtQIxCAIBJwIyCAEBpwIyCAEBtgIyCAECNgIzCAEBqAI0CAECqQI2CAEBOwI8CAEBPAI+CAEBrgI/CAEBPQJACAEBrwJBCAEBPgJCCAEBsAJDCAEBPwJECAEBsQJFCAEBsgJHCAEBQQJICAEBswJJCAEBtAJLCAEBOQJXCAEBSAJXCAEBOgJZCAECyQJZCAEBygJaCAEDOwJbCAECywJdCAECvQJgCAEBRwKECAEC1gKECAEERwKtCAEEPwLWCAECPgLZCAECtAL7CAEBMgIACQECsgIBCQEBMQICCQECIwIsCQEBowIsCQEBsgIsCQECsQIuCQEDsAIxCQEBpgJVCQEClwJWCQEBFgJYCQEDpQJZCQECnwL8CQEBDwIECgECkwIECgcBBQIvCgEBBAIwCgEDEgI0CgEBTQM1CgYBSwM2CgoBSgM3CgwBSgM4Cg0BSQM5Cg4BSQM6Cg8FSQM/Cg4BSgNACg0BSgNBCgwBSwNCCgoBTQNDCgcB8wFaCgEB8gFbCgEC8QFdCgEC/wFgCgEB9wFvCgEB9gFxCgEB8gF4CgEB8QF6CgEB7gF/CgEB7QGBCgEB3AGECgEB6wGECgEB2wGFCgEB2gGGCgIB6gGGCgEB2gGHCgEB2QGICgIB2QGJCgEB6AGJCgEB5wGLCgEC5gGNCgEB5QGOCgEB3QGQCgcBqAGdCgQBpwGeCgcBpgGfCgkBpQGgCgoBpQGhCgsBpAGiCgwBowGjCg0BowGkCgwBogGlCg0BoQGmCg0BoQGnCgwBoAGoCg0BnwGpCg0BnwGqCgwBngGrCg0BvgGrCgIBnQGsCg0BvAGsCgcBnQGtCgwBuwGtCgoBnAGuCgwBugGuCgoCmwGvCg0BmgGwCg0BuQGwCgsBmgGxCgwBuAGxCgwCmAGyCg4BmAGzCg0BtwGzCg0BlwG0Cg0BtgG0Cg4BlgG1Cg4BtgG1Cg0BlQG2Cg4BtQG2Cg0BlQG3Cg0BtAG3Cg4BUAG4CgIClAG4Cg4BtAG4Cg0BlAG5Cg0BswG5Cg0BUAG6CgMGkwG6Cg0BsgG6Cg4BkgG7Cg4BsQG7Cg4BkgG8Cg0BsQG8Cg0BkQG9Cg0BsAG9Cg0BkAG+Cg4BrwG+Cg4BjwG/Cg4BrwG/Cg0BUAHACgIBjwHACg0BrgHACg0BUAHBCgEBjgHBCg4BrQHBCg4BjQHCCg4BrQHCCg0BjQHDCg0BrAHDCg0BjAHECg0BqwHECg4BiwHFCg4BqwHFCg0BiwHGCg0BqgHGCg0BigHHCg0BqQHHCg4BiQHICg4BqQHICg0BiQHJCg0BqAHJCg0BiAHKCg0BpwHKCg4BhwHLCg4BpwHLCg0BhwHMCg0BpgHMCg0BhgHNCg0BpQHNCg4BhQHOCg4BpQHOCg0BhQHPCg0BpAHPCg0BhAHQCg0BowHQCg4BgwHRCg4BogHRCg4BggHSCg4BogHSCg0BggHTCg0BoQHTCg0BgQHUCg4BoAHUCg4BgAHVCg4BoAHVCg0BgAHWCg0BnwHWCg0BfwHXCg0BngHXCg4BfgHYCg4BngHYCg0BfgHZCg0BnQHZCg0BfQHaCg0BnAHaCg4BfAHbCg4BnAHbCg0BfAHcCg0BmwHcCg0BewHdCg0BmgHdCg4BegHeCg4BmgHeCg0BegHfCg0BmQHfCg0BeQHgCg0BmAHgCg4BeAHhCg4BmAHhCg0BeAHiCg0BlwHiCg0BdwHjCg0BlgHjCg4BdgHkCg4BlQHkCg4BdgHlCg0BlQHlCg0BdQHmCg0BlAHmCg0BUAHnCgEBdAHnCg4BkwHnCg4BUAHoCgMBcwHoCg4BkwHoCg0BUAHpCgQCcwHpCg0BkgHpCg0BcgHqCg4BkQHqCg4BUAHrCgUHcQHrCg4BkQHrCg0BcQHsCg0BkAHsCg0BGALsCgcBcAHtCg0BjwHtCg4BFwLtCgEBbwHuCg4BjwHuCg0BFgLuCgEBbwHvCg0BjgHvCg0BFQLvCgEBbgHwCg0BjQHwCg4BFALwCgIBbQHxCg4BjQHxCg0BFALxCgEBUAHyCgQCbQHyCg0BjAHyCg0BbAHzCg0BiwHzCg4BEwLzCgEBIgLzCgEBUAH0CgMBawH0Cg4BiwH0Cg0BEgL0CgEBIQL0CgIBUAH1CgEBawH1Cg0BigH1Cg0BIQL1CgEBagH2Cg0BiQH2Cg4BIAL2CgIBaQH3Cg4BiQH3Cg0BEAL3CgEBHwL3CgIBaQH4Cg0BiAH4Cg0BHwL4CgEBaAH5Cg0BhwH5Cg4BzwD6CgQI3gD6Ch8IOQH6CgULZwH6Cg4BhgH6Cg4BDgL6CgEBZgH7Cg4BhgH7Cg0BZgH8Cg0BhQH8Cg0BZAH9Cg8BhAH9Cg4BDAL9CgEBYgH+ChABhAH+Cg0BYQH/ChABgwH/Cg0BXwEACxEBggEACw4BCgIACwEBXQEBCxMBggEBCw0BzwACCwUB3wACCx0BWwECCxQBgQECCw0BzwADCwYB4AADCxsBWQEDCxUBgAEDCw4BCAIDCwEBzwAECwcD4gAECxUBVgEECxYBgAEECw0BOQEFCzIBfwEFCw0BOAEGCzEBfgEGCw4BBgIGCwEBzwAHCwgCNgEHCzEBfgEHCw0BNQEICzABfQEICw0BzwAJCwkCNQEJCy4BfAEJCw4BBAIJCwEBNAEKCy4BfAEKCw0BzwALCwoENAELCywBewELCw0CNQEMCykBAgIMCwEBNQENCycBewENCwwBNgEOCyQBegEOCwwBzwAPCwkDNgEPCyIBegEPCwsBAAIPCwEBOQEQCx0BeQEQCwwBeAERCwwBzwASCwgBdwESCwwB/gESCwEBzwATCwkLdgETCw0BdgEUCwwB/QEUCwEBdQEVCwwB/AEVCwEBdAEWCw0BcwEXCw0B+wEXCwEBcgEYCw0CcQEaCw0B+QEaCwEBcAEbCw0B+AEbCwEBbwEcCw4B9wEcCwECbgEdCw4BzwAeCwgBbQEeCw4BBQIeCwECzwAfCwkDbQEfCw0BOQEgCx0BbAEgCw4B9QEgCwEBBAIgCwIBNgEhC0MBBAIhCwEBzwAiCwoENgEiC0IB9AEiCwEBAwIiCwIBNQEjC0MBAgIjCwIBNQEkC0IBNAElC0IC8gElCwEBzwAmCwkCNQEnC0ABzwAoCwgCNQEoCz8B8AEoCwEBNgEpCz0BzwAqCwcD6AAqCz8BOAEqCzsB7wEqCwEB5wArC0IBOQErCzgB5gAsC0MBOQEsCyELzwAtCwYB5QAtC0UK7QEtCwEBzwAuCwUBzwAvCwQI7AEvCwEB6gEyCwEB6QE0CwEBUAE3CwoC5wE3CwEBUAE5CwkB5gE5CwEBUAE6CwcBUAE7CwEBUAE8CwMBUAE9CwQC4wE+CwEBUAE/CwUH4gFACwEBUAFGCwQC3gFHCwEBUAFICwMB3QFICwECUAFJCwEB7AFJCwEB6wFKCwEC6gFMCwIB6gFNCwEB6QFOCwEByQFyCwEB1wF0CwEC1gF2CwEDUAF4CwEB1QF5CwEBRQF8CwEBRAF9CwECUgGBCwEByQGfCwECyAGiCwECOAGnCwEDxwH0CwEDOQH6CwED0AEeDAEC0QEhDAEDQgEjDAEBUQEjDAEBQwElDAEC0QI9DAYBzwI+DAoBzgI/DAwBzgJADA0BzQJBDA4BzQJCDA8FzQJHDA4BzgJIDA0B3QFJDAECzgJJDAwBzwJKDAoB0QJLDAYB3gFMDAEDTwFNDAECUAFQDAEB6wF1DAECXAF2DAEC7AF4DAECXQF5DAEC3QF5DAEBZwGeDAECdgGeDAEBaAGhDAEC9wGhDAED6QGlDAEBbwHIDAEE/gHMDAEBcQHxDAEBcgH0DAECAQL2DAEC8wH6DAEBAgL6DAEC"],[2,"DQLAAgECBALqAgECAwLtAgECEgLuAgEB9wEUAwEB9gEVAwIB9gEWAwEDTAKyAwECSwK1AwEBQQLaAwECQALdAwECOQIFBAEDrQFVBAEDrgFaBAEBtwGABAEDWwJoBgEBOwMUCAMB1gKuCAEETQLaCAEBzQLaCAEDzALdCAEBwAIDCQECPwIGCQEBvwIGCQECvgIICQEBIgItCQEDMAIxCQEBJAJdCQEB"],[4,"EAKOAgEDDwKRAgICDgKTAgMCDQKVAgQCDAKXAgUCCwKZAgYCCgKbAgcDCQKeAggCCQKgAhIBCgKhAhECCwKjAhABDAKkAg4BDQKlAg0CDgKnAgsBDgKoAgkBEAKpAgYBDQLDAggBDALEAgoBCwLFAgwDCgLIAg4DCQLLAg8BCQLMAg4CCQLOAg0CCgLQAgsBCwLRAgkBDQLSAgUBBALwAgcBAwLxAgkBAgLyAgsBAQLzAgwBAQL0Ag0BAAL1Ag4BAAL2Ag0C/wH4Ag4D/wH7Ag0C/gH9Ag0B/QH+Ag0B/QH/AgwB/QEAAwsB/AEBAwID/AEEAwEB+wEFAwIC+wEHAwEDAAImAwEBQQKmAwEBQAKoAwECPwKqAwEBPgKrAwICPQKtAwIBPAKuAwMBPAKvAwIBOwKwAwMBOgKxAwQBOQKyAwUBOAKzAwYBNwK0AwYBNgK1AwcBNQK2AwgBNAK3AwgBMwK4AwkBMgK5AwoBMQK6AwoBMAK7AwsBLwK8AwwBLgK9AwwCLgK/Aw8BLQLAAw8BLQLBAw4BLQLCAw0BLgLDAwsBLgLEAwoBLwLFAwgBMQLGAwUBMQLZAwkBMALaAwIBMwLaAwkBLgLbAxABLQLcAxEBLALdAxIDLALgAxEBKwLhAxIBKwLiAxEBKwLjAxABLALkAw0BLALlAwsBLgLmAwgBLwLnAwUBLAICBAEBKQIDBAsBJwIEBA8BJgIFBBABJQIGBBICJAIIBBMBJAIJBBIDJAIMBBABJAINBA8BJQIOBA4CJwIQBAwCJwISBAMBKAITBAIHKQIaBAEBqAEmBAECpwEoBAICpgEqBAMCpQEsBAQCpAEuBAUBpAEvBAYBowEwBAcDogEzBBQCoQE1BBUBoQE2BBYCogE4BBUCowE6BBQBpgE7BAMBqgE7BA0BqgE8BAwBqwE9BAsBqwE+BAoBrAE/BAgBsgFZBAUBsQFaBAgBsAFbBAkBrwFcBAsDrgFfBA0CrQFhBA4CrgFjBA0DrgFmBAwBrwFnBAoBrwFoBAkBsQFpBAUBuwGABAUBugGBBAcBuAGCBAoBtwGDBAECuQGDBAkBuQGEBAoBtgGFBA0BtgGGBA4EtgGKBA0CtgGMBA4BtgGNBAYBtwGOBAUBuAGPBAQBuAGQBAUBuQGRBAQCuQGTBAUBugGUBAQCuwGWBAQBvAGXBAMBvQGYBAIBvgGZBAIBvwGaBAEBwAGcBAEBoAGKBQQBnQGLBQkBmwGMBQwBmwGNBQ0CmwGPBQ4DnAGSBQ0CnQGUBQsBngGVBQkBoAGWBQUBhgGrBQMBhgGsBQUBhgGtBQYDlgGuBQIBlgGvBQMEhQGwBQcBhQGxBQYDlgGzBQIDpwHDBQMBpQHEBQcBpAHFBQoBpAHGBQsBowHHBQ0DpAHKBQ0CpQHMBQsBpgHNBQoBpwHOBQgBUgL5BQEEUQL9BQICUQL/BQMDUAICBgQBUAIDBgwDTwIGBg0BTwIHBgwETQILBg8BTAIMBhABTAINBgkFVgINBgYFTAISBhABTQITBg8BTgIUBg0BUQIVBgcBTwI0BgcBTAI1BgwBSwI2Bg4BSgI3BhABSgI4BgwEVwI4BgMCVwI6BgICSgI8Bg8BSgI9Bg4BSwI+Bg0BTAI/BgsBTwJABgcBUgJJBgQBUAJKBgcBTwJLBgkBTgJMBgoBTgJNBgsDTgJQBgwEHAJSBgIBGgJTBgUBGQJUBgYBTgJUBg0CGAJVBggCTwJWBgMDGAJXBgkCGAJZBgoBTwJZBgIDGAJaBgkBGQJbBggBGQJcBgcBGQJdBgYBGgJeBgQBGgJfBgEBRgJfBggBQwJgBgwBQgJhBg0BQgJiBgwBQQJjBg0BQQJkBgwEuwFmBgMBCAJmBgEBCgJmBggBuwFnBgQBAwJnBhABugFoBgYFAgJoBhIDQgJoBgsBQwJpBgoBRQJqBgcBAgJrBhMBRwJrBgUBAQJsBhQCugFtBgUBugFuBgQBAQJuBhUDugFvBgMBAgJxBhQBAwJyBhMBBQJzBhEBBgJ0BhABCAJ1Bg4BCgJ2BgsBDQJ3BggBEAJ4BgMBfwGDBgEBfAGEBgYBewGFBggBegGGBgsBegGHBgwCegGJBg0CewGLBgsBfAGMBgoBfQGNBgcBCwKPBgUBCAKQBgkBBwKRBgsBBgKSBgwCBQKUBg0EBgKYBgsBBgKZBgoBCAKaBgcBCwKbBgIB2wGdBgEDtgGiBgEBtQGjBgMFtQGoBgIBtQGpBgEB3AHIBgEB3AHJBgMF3AHOBgEB7AHgBgIB7AHhBgMC7AHjBgQE7AHnBgMB9gHxBgMB9QHyBgQB9AHzBgUCTQPzBgED9AH1BgYB8wH2BgcCTAP2BgIE8wH4BgYB8wH5BgUB8wH6BgQBSwP6BgMB8wH7BgIBSwP7BgQDSgP+BgUCSgMABwQESgMEBwMFmQEFBwIBlgEGBwYClQEIBwcBlAEJBwgBSgMJBwIBlAEKBwcDSQMKBwMElAENBwYBlwEOBwIBiAEQBwEChwESBwIChgEUBwMBhgEVBwIB/AIZBwIB+AIaBwgB9AIbBw0B8QIcBxEB8AIdBxIB7wIeBxQB7gIfBxYB7gIgBxcC7QIiBxkC7AIkBxoB/gElBwIB7AIlBxsC/gEmBwMB/QEnBwUC6wInBxsC6wEpBwEB/AEpBwcC6wIpBxoB6AEqBwUB6gIqBxkB5gErBwcB+wErBwcC6gIrBxgB5QEsBwgB6gIsBxYB5AEtBwgC+wEtBwYB6gItBxQBewMtBwMBuQEuBwQB+gEuBwYB6gIuBxABegMuBwUBtwEvBwcB5AEvBwcD+gEvBwUB6gIvBwwBeAMvBwgBtwEwBwkB+QEwBwQB6wIwBwMBIAMwBwIBdwMwBwkBtgExBwsBIAMxBwQBdgMxBwsBtQEyBw0F5AEyBwYCHwMyBwYBdgMyBwwEHwMzBwcB5QE0BwQBHwM0BwgB5gE1BwMBHgM1BwkDdQM2BwwCtgE3BwsCHQM4BwkCdQM4BwsBtgE5BwoBdQM5BwkBtwE6BwcBHAM6BwoBdgM6BwcBuAE7BwMBGwM7BwsDvQE+BwMBGgM+BwwBuQE/BwgB+wE/BwQBGgM/Bw0BuAFABwoC+gFABwcBGQNABw4C+QFBBwgBtwFCBwwC+AFCBwkBGANCBw8C+AFDBwoBtwFEBwsC+AFEBwkCFwNEBxACuAFGBwsC+QFGBwgBFgNGBxEC+QFHBwcBuQFIBwoB+gFIBwUBFQNIBxMBuQFJBwkBFANJBxQFugFKBwgBuwFLBwUBEwNOBxUBEwNPBxQBEwNQBxUBEwNRBxQDFANUBxMCFQNWBxICFgNYBxECFwNaBxACGANcBw8BGQNdBw4BGgNeBw0BGgNfBwwBGwNgBwsBHANhBwoBHgNiBwcBlwFjBwUBlwFkBwYBlwFlBwcClgFnBwgClgFpBwcBlQFqBwcBlQFrBwYBlgFsBwEBUARvBwIBUARwBwQBUARxBwUEUgR1BwIBNgKQBwQBNQKRBwcBNAKSBwsBMwKTBwwBMgKUBw4BMQKVBw8BMAKWBxADMQKZBw4CMgKbBwwBMwKcBwsBpgGdBwQBNAKdBwkBpQGeBwYBNgKeBwYBpAGfBwgBpAGgBwkBpAGhBwoBpQGiBwkCpQGkBwoEpgGoBwMBrQGoBwIB9QG8BwECMQMFCAgBLwMGCAkBLgMHCAkBLQMICAkBLAMJCAkBKwMKCAoCKgMMCAsCKQMOCAwCKQMQCA0BKQMRCA4BKgMSCA4BKwMTCA4BLQMUCA4ByAKQCAEExwKUCAICxgKWCAMCxQKYCAQCxAKaCAUCwwKcCAYBwgKdCAcBwQKeCAgBwAKfCAkCvwKhCAoBvgKiCAsBvQKjCAwCvAKlCA0CvAKnCA4BvAKoCBABvAKpCBEBvQKqCBICvQKsCBMBvgKtCBICvwKvCBEBwAKwCBABwQKxCA8BxAKyCAsBOwLMCAcBOgLNCAgBOQLOCAkCOALQCAoBvALQCAYBOALRCAkDuwLRCAkBugLSCAwBugLTCA4BOQLUCAgBugLUCA8BOgLVCAYBuQLVCBEBOgLWCAUBuQLWCBIEOwLXCAQBPALYCAMBPQLZCAECugLaCBEBPALbCAMBuwLbCBABOwLcCAMBvQLcCA0BOgLdCAQBvwLdCAoBOQLeCAUBNwLfCAYBNgLgCAcBNALhCAkBMwLiCAoBMQLjCAsBMALkCAwBLwLlCA0BLgLmCA0DLQLpCA0BLALqCA4DLALtCA0BLQLuCAsBLgLvCAgBMALwCAUBLgL3CAcBsAL3CAUBLQL4CAoBqwL4CAwBLAL5CA0CqgL5CA4BqQL6CA8BKwL7CA8CqQL7CAsBtQL7CAMBqQL8CBABKwL9CBABqAL9CBIBLAL+CA8CqAL+CBMBqQL/CBICLQIACQUCMwIACQgBMwIBCQcBqQIBCQkBLgICCQMBMgICCQgBqgICCQgBLwIDCQIBMgIDCQcBqwIDCQcBLwIECQoBrAIECQUDMQIFCQcBMgIGCQUBrAIHCQQBrQIICQMCrQIKCQICrAIMCQMBrAINCQIDrAIQCQEDHwIfCQYBHgIgCQgBHgIhCQkBHQIiCQsBHQIjCQwCHgIlCQsDHwIoCQoBIAIpCQgBIQIqCQcBIQIrCQYBIgIsCQEBJAIsCQIBFgJJCQQBFAJKCQcBEwJLCQkBEgJMCQsBEgJNCQwBEQJOCQ0CEgJQCQwBEgJRCQ0BEwJSCQwCFAJUCQwBFAJVCQQCFAJXCQMBFAJYCQIEFQJcCQEE"]]);function Kr(e,t,o,a,l,r){if(e)return t<-25||t>19||o<-31||o>-5?!1:Ai.has(Math.round((o+31)*20)*881+Math.round((t+25)*20));if(t<-30||t>30||o<-28||o>139)return!1;let i=Hr.get(Math.round((o+28)*20)*1201+Math.round((t+30)*20));return i===1?!0:i===2?a<5.4:i!==4||a<=15.83?!1:l==null||Hr.get(Math.round((r+28)*20)*1201+Math.round((l+30)*20))!==4}var Go=-7.4,Mt=-6.16,Uo=-27.5,jr=-5.62,B1=e=>Go-e,w1=e=>e-Uo;function sa(e,t,o=0,a=new Wr.Vector3){return a.set(Go-e,o+Mt,-t-Uo)}var Jr=`
uniform float day;
uniform vec2 circuit;
vec3 roomPoint(vec3 p){return vec3(27.5-p.z,p.y+6.16,p.x+7.4);}
vec3 worldPoint(vec3 p){return vec3(-7.4+p.z,p.y-6.16,27.5-p.x);}
vec3 worldAxis(vec3 d){return vec3(d.z,d.y,-d.x);}
`;function na(e,t){if(e<3.82||t<-36.5||t>1.31||e>37)return 0;let o=$(13.48,14.54,e)*(1-$(25,36,e)),a=$(-35.67,-31.5,t)*(1-$(-4,.83,t)),l=$(4.11,5.35,e)*$(-7.98,-7.11,t)*(1-$(-5,-4,t)),r=$(8.67,9.59,e)*$(-10.33,-9.07,t)*(1-$(-5,-3.8,t)),i=$(10.89,11.77,e)*$(-10.38,-9.03,t)*(1-$(-7.1,-6.03,t));return Math.max(o*a,l*.219,r*.327,i*.633)}function Yr(e,t){if(!/^(Loam|Scree|Heath)$/.test(t))return;let o=e.attributes.position;for(let a=0;a<o.count;a++){let l=o.getX(a),r=-o.getZ(a),i=na(l,r);if(i<=0)continue;let m=o.getY(a),B=-8.949-.054*Math.max(0,-r-10);o.setY(a,Math.min(m,m+(B-m)*i))}e.computeBoundingSphere()}var Or=(e,t,o,a,l,r)=>e>=o&&e<=a&&t>=l&&t<=r;function _r(e,t,o=[],a=!0){let l=!1;function r(p,s){return l?p>-12.36?"stairs":s<-5.49?"ward":s<10.8?"passage":p<-18.21&&s<14.91?"pump":p<-12.36?"river":"stairs":p>54&&!(s>15.57&&p<58.8)?"ridge":"road"}function i(p,s){return s<-5.49?Mt+e.altitude(B1(s),w1(p)):p<-24.3?Mt+.54*Math.min(1,Math.max(0,(s-9.864)/1.117)):p<-12.51?jr:s>=15.698?jr+1.853*Math.min(1,(p+12.51)/3.355):s>11.641?-3.767+2.032*Math.min(1,(15.698-s)/3.907):s>=9.753?-1.735:s>5.31?-1.735+2.19*Math.min(1,(9.753-s)/4.293):.455+(t.altitude(p,s)-.455)*(1-$(3.225,4.416,s))}function m(p,s){let x=(g,v,w,d)=>Or(s,p,g,v,w,d);return s<-5.61&&!e.blocked(B1(s),w1(p))||x(-6.239,-4.89,-28.063,-26.937)||x(-5.039,11.516,-28.011,-26.982)||x(10.348,11.312,-28.174,-26.765)?!0:x(11.245,14.34,-29.017,-18.971)?!(p>-23.792&&p<-19.754&&(s<14.009||s>14.274)):!!(x(14.012,16.023,-26.226,-25.114)||x(15.176,17.205,-27.36,-24.841)||x(15.887,17.212,-29.999,-7.38)||x(10.04,16.724,-8.707,-7.411)||x(9.904,11.34,-8.693,-5.358)||x(2.791,10.81,-6.719,-5.376))}function B(p,s){l=Or(s,p,3.74,17.538,-30.741,-4.95)&&m(p,s)||p<-23&&p>-32.6&&s<-5.331}function n(p,s,x,g){if(!l&&Ur(p,s,g,x)||a&&Kr(l,s,p,t.elapsed?.()||0,x,g))return!0;for(let v=l?0:1;v<(l?1:3)&&v<o.length;v++){let w=o[v].root.position;if((w.x-s)**2+(w.z+p)**2<.405*.405)return!0}return l?s<3.425&&p>-7&&p<-5.12?!1:!m(p,s):s>3.722&&p>=-6.713&&p<=-5.388&&s<5.55?!1:p<-3.25&&p>-11.25&&s>=4.17||p<-11.22&&s>t.center(p)+4.13||p<.45&&p>=-3.25&&s>6.251||p<1.67&&s>8.5||s>10.22&&p<3.87+.73*Math.sin(s*1.13)?!0:t.blocked(p,s)}function f(p,s){s<3.461&&p>=-7.055&&p<=-5.055&&(l=!1),s>=3.772&&s<4.27&&p>=-6.72&&p<=-5.38&&(l=!0)}function c(p,s){return l?i(p,s):t.altitude(p,s)}return{area:r,altitude:c,blocked:n,enterAt:B,follow:f,lowerFloor:i,lowerworld:()=>l,begin:p=>{l=p===0}}}import*as Pe from"./lib/three.module.min.js";var Xr=`
float tubeMirror(vec3 p,vec3 ray,vec3 center,float blur,float halfLength){
 vec3 d=center-p;
 float travel=dot(ray,d);
 vec3 off=ray*travel-d;
 float x=clamp(off.x/max(.021,1.-ray.x*ray.x),-halfLength,halfLength);
 off+=x*(ray.x*ray-vec3(1.,0.,0.));
 float radius=.049+blur*max(.22,travel);
 float err=dot(off,off)/(radius*radius);
 return step(.0,travel)*inversesqrt(.83+.064*travel*travel)/(1.+err*(1.91+.607*err));
}
float lineBank(vec3 p,vec3 ray,float blur){
 vec3 emit=vec3(0.,-3.512,27.52);
 return tubeMirror(p,ray,emit+vec3(-3.67,0.,0.),blur,.403)+
        tubeMirror(p,ray,emit+vec3(1.9,0.,0.),blur,.401)+
        tubeMirror(p,ray,emit+vec3(7.31,0.,0.),blur,.405);
}
float beamStrength(vec3 p,vec3 n,vec3 bulb){
 vec3 d=bulb-p;
 float fall=.485+dot(d,d);
 float cone=smoothstep(-.09,.59,d.y*inversesqrt(fall));
 float facing=.107+.893*sat(dot(normalize(d),n));
 return (facing*cone+.036)/fall;
}
`,Zr=`
 // Three wet lanes. Ferro-concrete absorbs the return and seals dark. 
 // The bracket, the fitting and the damp concrete have different highlights.
 float inGallery=smoothstep(-5.725,-5.419,P.x)*(1.-smoothstep(9.98,10.314,P.x))
       *(1.-smoothstep(1.061,1.294,abs(P.z-27.5)))*(1.-smoothstep(-3.163,-2.986,P.y));
 float inPlant=room*(1.-inGallery);
 float hydraulics=sat(inGallery+inPlant);
 if(hydraulics>0.){
   vec3 center0=vec3(-3.67,-3.512,27.52),center1=vec3(1.9,-3.512,27.52),center2=vec3(7.31,-3.512,27.52);
   float bulbLight=inGallery*(beamStrength(P,n,center0)+beamStrength(P,n,center1)+beamStrength(P,n,center2));
   vec3 mainLamp=vec3(12.68,-2.653,27.24),farLamp=vec3(12.68,-2.653,21.539);
   bulbLight+=inPlant*(beamStrength(P,n,mainLamp)+beamStrength(P,n,farLamp));
   vec3 lampTint=vec3(1.,.808,.594)*powerBus;
   // Blend between the integrated diffuse return and a cooler bounce from
   // the clinic and pump. Maintain enough separation in the far corners.
   float jitted=smoothstep(.17,.73,.33*guide.b+.47*fine.g+.32*rivulets);
   float aged=clamp(.32+.431*jitted+.39*wetness,.12,.95);
   float maskBeam=sat(abs(P.z-27.5)*1.06)*smoothstep(-5.3,-4.5,P.y);
   float shadowFactor=ao0*(.23+.77*smoothstep(.017,.371,energy+.04));
   vec3 neutral=vec3(.095,.121,.144)+.26*vec3(.099,.13,.157)*cos(.621*P.x);
   vec3 more=albedo*shadowFactor*(lampTint*bulbLight*(1.163-.262*maskBeam)+neutral*hydraulics);
   col*=vec3(1.)+hydraulics*vec3(-.17,-.072,.019);
   col+=more;
   float floorEffect=(1.-smoothstep(.007,.048,abs(P.y+(inGallery>.5?6.16:5.62))))*smoothstep(.84,.992,g.y);
   float runoff=.0;
   if(floorEffect>.0){
       vec3 pore=texture2D(weather,P.xz*vec2(.949,1.53)).rgb;
       vec3 spread=texture2D(mist,P.xz*vec2(.724,1.183)).rgb;
       float sidewall=smoothstep(.341,.68,abs(P.z-27.5));
       runoff=smoothstep(.389,.677,.35*pore.g+.264*mask.r+.33*spread.b+.118*guide.r+.151*sidewall+.067*(fine.g-.5));
       float walking=1.-smoothstep(.124,.482,abs(P.z-27.5));
       runoff=mix(runoff,.27+.73*runoff,walking);
       col*=1.-.24*runoff;
       n=normalize(mix(g,n,.183-.088*runoff));
       n.xz+=vec2(.039,.021)*(spread.br-.5)+vec2(.107,.057)*(fine.rg-.5);
       n=normalize(n);
       aged=clamp(runoff+.219,.183,1.);
   }
   float specMask=mix(.043+.307*metal,.553,floorEffect)+.093*wetness;
   float dull=mix(.157,.041,sat(aged*(.547+.415*metal)+floorEffect*.345));
   vec3 fit=normalize(mix(n,g,.327+.281*metal));
   vec3 reflectDir=reflect(-V,fit);
   float hot=inGallery*lineBank(P,reflectDir,dull);
   hot+=inPlant*(tubeMirror(P,reflectDir,mainLamp,dull,.661)+tubeMirror(P,reflectDir,farLamp,dull,.664));
   float broad=inGallery*lineBank(P,flatR,.349)+inPlant*(tubeMirror(P,flatR,mainLamp,.27,.621)+tubeMirror(P,flatR,farLamp,.27,.621));
   float lightMask=sat(.22+shadowFactor*1.93);
   col+=lampTint*lightMask*specMask*(.381+.734*aged)*(.857+.936*gloss)*(hot*(1.023+.889*aged)+.211*broad);
   float aoWall=smoothstep(.106,.15,abs(P.z-27.5)-.477);
   if(floorEffect>.0)col+=wetness*floorEffect*vec3(.045,.055,.068)*(.63+.46*powerBus)*(1.-.789*aoWall)*(.62+.916*runoff);
 }
`;import*as bt from"./lib/three.module.min.js";var $r=new bt.Matrix4,ia=new bt.Frustum;function _e(e,t=0,o=[2,0],a=16){if(!Z)return e;let l=e.geometry;if(!l.index||l.index.count<7700||l.groups.length||l.drawRange.start)return e;let{array:r,count:i}=l.index,m=l.attributes.position.array;l.computeBoundingBox();let B=l.boundingBox,n=B.min.toArray(),f=B.max.toArray(),c=new r.constructor(i*o.length),p=[],s=new Uint32Array(a),x=new Uint32Array(a);for(let v of o){let w=p.length*i,d=(a-1e-4)/(f[v]-n[v]+1e-5),h=Array.from({length:a},()=>new bt.Box3),A=v,b=n[v];s.fill(0);for(let y=0;y<i;y+=3){let u=(m[r[y]*3+A]-b)*d|0;s[u]+=3}let z=w;for(let y=0;y<a;y++)x[y]=z,z+=s[y];for(let y=0;y<i;y+=3){let u=(m[r[y]*3+A]-b)*d|0,{min:C,max:E}=h[u];for(let P=y;P<y+3;P++){let L=r[P],k=L*3;c[x[u]++]=L;let I=m[k],T=m[k+1],S=m[k+2];C.x=Math.min(C.x,I),C.y=Math.min(C.y,T),C.z=Math.min(C.z,S),E.x=Math.max(E.x,I),E.y=Math.max(E.y,T),E.z=Math.max(E.z,S)}}let Q=[];for(let y=0;y<a;y++){if(!s[y])continue;let u=h[y];u.expandByScalar(t+.03),Q.push({box:u,start:x[y]-s[y],end:x[y]})}p.push(Q)}l.setIndex(new bt.BufferAttribute(c,1)),l.setDrawRange(0,i),l.boundingSphere||l.computeBoundingSphere(),l.boundingSphere.radius+=t,l.userData.viewCuts=!0;let g=!1;return e.onBeforeRender=function(v,w,d){if(g=!1,l.drawRange.start!==0||l.drawRange.count!==i)return;$r.multiplyMatrices(d.projectionMatrix,d.matrixWorldInverse).multiply(this.matrixWorld),ia.setFromProjectionMatrix($r);let h=0,A=i;for(let b of p){let z=0,Q=b.length-1;for(;z<=Q&&!ia.intersectsBox(b[z].box);)z++;if(z>Q){A=0;break}for(;Q>z&&!ia.intersectsBox(b[Q].box);)Q--;let y=b[Q].end-b[z].start;y<A&&(A=y,h=b[z].start)}A!==i&&(l.setDrawRange(h,A),g=!0)},e.onAfterRender=function(){g&&(l.setDrawRange(0,i),g=!1)},e}function es(){let e=new bt.Vector3,t=new bt.Vector3,o=0,a=0,l=0,r=0,i=!1;function m(n,f,c){if(i=!1,!Z||!n||!f)return;let p=c.xr.isPresenting,s=0,x=0,g=0;if(p){let d=c.xr.getCamera().cameras;if(d.length!==2)return;for(let h of d){let A=h.projectionMatrix.elements;if(!(A[0]>.1&&A[5]>.1&&A[11]<-.8))return;s=Math.max(s,(1+Math.abs(A[8]))/A[0]),x=Math.max(x,(1+Math.abs(A[9]))/A[5])}g=d[0].quaternion.angleTo(d[1].quaternion)+.023}else{let d=f.projectionMatrix.elements;s=(1+Math.abs(d[8]))/d[0],x=(1+Math.abs(d[9]))/d[5]}let v=Math.atan(s)+g+.116,w=Math.atan(x)+g+.116;v>1.48||w>1.48||(l=Math.cos(v),r=Math.cos(w),o=Math.sin(v),a=Math.sin(w),e.set(1,0,0).applyQuaternion(n),t.set(0,1,0).applyQuaternion(n),i=!0)}function B(n,f,c,p,s){return i&&(Math.abs(n*e.x+f*e.y+c*e.z)*l>p*o+s||Math.abs(n*t.x+f*t.y+c*t.z)*r>p*a+s)}return{select:m,outside:B}}import*as Ue from"./lib/three.module.min.js";var ts=`
float slabLight(vec3 origin,vec3 end,vec3 lampPos,vec2 lengthXZ,vec2 slope,float height){
 vec3 start=origin-lampPos;
 vec3 travel=end-origin;
 float distance0=length(travel);
 vec3 axis=travel/max(.0001,distance0);
 vec3 center=vec3(slope.x,-1.,slope.y)*(.33*height);
 float k=dot(center-start,axis);
 vec3 reject=start-center+axis*clamp(k,0.,distance0);
 if(dot(reject,reject)>(height+.81)*(height+.81))return 0.;
 // Two apertures, the glass at the source and a spreading cone below.
 vec3 perpendicular=start-axis*dot(start,axis);
 vec3 bulb=perpendicular/(vec3(lengthXZ.x,.089,lengthXZ.y)+vec3(.102,.024,.102));
 float halo=exp(-dot(bulb,bulb)*.784)*smoothstep(-.142,.031,distance0+dot(start,axis))*step(dot(start,axis),.0);
 float core=dot(start,axis);
 float bloom=exp(-17.32*dot(perpendicular,perpendicular)/(1.+.028*core*core));
 halo+=.38*bloom*smoothstep(-.031,.421,distance0+core)*step(core,0.);
 // Shear the cone along its mounting axis, then clip the entrance and
 // exit to [0,distance0]. Walls crossing the beam stop the integral.
 vec3 v=axis,s=start;
 s.xz+=s.y*slope;
 v.xz+=v.y*slope;
 vec2 inv=1./(.323+lengthXZ);
 float p0=-dot(s.xz*inv,v.xz*inv)/(.0004+dot(v.xz*inv,v.xz*inv));
 float h=clamp(-(s.y+clamp(p0,.0,distance0)*v.y),.0,height);
 float wide=.091+.369*h;
 vec3 width=vec3(wide+lengthXZ.x,.437*height,wide+lengthXZ.y);
 vec3 g=v/width;
 vec3 a=(s+vec3(0.,.306*height,.0))/width;
 float invLen=inversesqrt(dot(g,g));
 float depth=-dot(a,g)*invLen*invLen;
 vec3 point=a+g*depth;
 float d2=dot(point,point);
 if(d2>4.76)return halo;
 float edge=1.56*invLen;
 float mid=clamp(depth,0.,distance0);
 float lower=max(.0,depth-edge),upper=min(distance0,depth+edge);
 float sampleT=mid*.51+.245*(lower+upper);
 vec3 relative=start+sampleT*axis;
 float high=-relative.y/height;
 float inside=smoothstep(-.069,.051,high)*(1.-smoothstep(.53,1.04,high));
 float thick=max(.0,upper-lower)/max(.082,edge*1.55);
 vec3 q=relative*vec3(1.77,.724,1.81);
 vec2 uv=vec2(q.x+.45*q.z-.61*q.y,q.z-.62*q.x+.42*q.y);
 vec3 motes=texture2D(mist,.61*uv+clock*vec2(.0089,.019)).rgb;
 float thin=.574+.536*motes.g+.317*motes.b;
 float phase=.828+.183*abs(axis.y)+.216*pow(max(.0,axis.y),4.);
 float range=1./(1.+.0161*core*core);
 float cone=exp(-1.491*d2)*inside*thick*thin*phase*(1.548-.762*high);
 return halo*(.414+.905*range)+cone*(.239+range);
}
vec3 torchAir(vec3 p,vec3 eye){
 if(beam<.5)return vec3(0.);
 vec3 travel=p-eye;
 float d=length(travel);
 vec3 ray=travel/max(.01,d);
 vec3 source=eye-lamp;
 float proj=dot(ray,dir),a=dot(source,dir);
 if(proj<.61&&a<.01)return vec3(0.);
 float path=min(5.86,d);
 vec3 mid=source+ray*path*.522;
 float radius=.096+.239*max(.0,dot(mid,dir));
 vec3 lateral=mid-dir*dot(mid,dir);
 float fall=exp(-dot(lateral,lateral)/(radius*radius));
 float scatter=smoothstep(.058,.452,dot(mid,dir))*fall;
 float mote=texture2D(mist,.379*mid.xy+.127*mid.z-vec2(.015,.043)*clock).g;
 return vec3(.053,.057,.054)*scatter*(1.-exp(-.46*path))*(.423+.89*mote);
}
vec3 conduitAir(vec3 eye,vec3 p,float power){
 if(eye.x< -7.73||eye.x>26.1||eye.z<3.65||eye.z>32.34)return vec3(0.);
 vec3 c=vec3(.0);
 if(eye.x<12.71&&eye.z>24.14){
    float l=slabLight(eye,p,vec3(-3.67,-3.512,27.52),vec2(.335,.022),vec2(.086,-.104),2.62);
    l+=slabLight(eye,p,vec3(1.90,-3.512,27.52),vec2(.335,.022),vec2(-.095,.073),2.56);
    l+=slabLight(eye,p,vec3(7.31,-3.512,27.52),vec2(.335,.022),vec2(.036,-.104),2.336);
    l+=.529*slabLight(eye,p,vec3(-5.59,-3.407,27.5),vec2(.021,.379),vec2(.281,.074),1.912);
    c+=l*vec3(.163,.133,.094);
 }
 if(eye.x>2.3&&eye.z>13.72){
    float l=slabLight(eye,p,vec3(12.68,-2.653,27.24),vec2(.513,.094),vec2(.047,-.095),2.932);
    l+=slabLight(eye,p,vec3(12.68,-2.653,21.539),vec2(.513,.094),vec2(.092,.147),2.936);
    c+=l*vec3(.183,.125,.073);
 }
 if(eye.x>10.47){
    float l=slabLight(eye,p,vec3(15.247,-3.24,16.333),vec2(.014,.432),vec2(.343,-.064),2.233);
    l+=slabLight(eye,p,vec3(15.066,-2.91,25.616),vec2(.024,.23),vec2(.345,.084),2.17);
    c+=l*vec3(.19,.133,.074);
    // Amber light escaping horizontally from two mullioned bays.
    float bay=slabLight(eye,p,vec3(14.968,-3.329,22.13),vec2(.112,1.03),vec2(.958,-.195),2.134);
    c+=bay*vec3(.091,.059,.031);
 }
 return power*c;
}
vec3 facilityAir(vec3 eye,vec3 p,vec2 circuit){
 vec3 c=vec3(0.);
 if(abs(eye.x+17.7)<15.1&&abs(eye.z+43.)<15.7){
    float inside=1.-smoothstep(-13.72,-12.28,eye.x);
    if(inside>.002){
       float l=slabLight(eye,p,vec3(-15.80,.832,-41.6),vec2(.068,.429),vec2(.011,.026),2.792)*circuit.y;
       l+=slabLight(eye,p,vec3(-15.80,.832,-46.1),vec2(.068,.429),vec2(.112,-.044),2.792)*circuit.x;
       c+=inside*l*vec3(.104,.139,.129);
       c+=inside*vec3(.139,.082,.034)*slabLight(eye,p,vec3(-21.752,-.66,-41.621),vec2(.066),vec2(.32,.12),1.213)*(.117+.883*circuit.y);
    }
    c+=vec3(.182,.102,.041)*slabLight(eye,p,vec3(-12.523,.662,-40.),vec2(.08,.436),vec2(.349,-.116),2.528)*(.25+.76*circuit.y);
 }
 if(abs(eye.x-22.)<9.6&&abs(eye.z+49.)<11.7){
    float l=slabLight(eye,p,vec3(18.967,-8.419,-46.003),vec2(.482,.063),vec2(.093,.037),2.632);
    l+=slabLight(eye,p,vec3(23.21,-8.419,-47.371),vec2(.482,.063),vec2(-.062,.028),2.576);
    float farTube=slabLight(eye,p,vec3(21.86,-8.419,-53.43),vec2(.431,.072),vec2(.041,.062),2.439);
    c+=vec3(.112,.157,.148)*(l*circuit.x+farTube*circuit.y);
    c+=vec3(.148,.093,.041)*slabLight(eye,p,vec3(27.2,-8.849,-47.794),vec2(.071),vec2(.439,.08),1.764)*(.14+.86*circuit.y);
 }
 if(abs(eye.x+16.5)<7.61&&abs(eye.z+114.)<8.81){
    c+=vec3(.116,.157,.148)*slabLight(eye,p,vec3(-16.407,.378,-114.),vec2(.44,.075),vec2(0.,.04),2.759)*(.156+.844*circuit.x);
    c+=vec3(.143,.105,.053)*slabLight(eye,p,vec3(-13.024,-.329,-116.049),vec2(.071),vec2(.114,-.332),1.67)*(.32+.68*circuit.y);
 }
 return c;
}
`;var x1=`
vec3 dropHash(vec2 q){
  vec3 p=fract(q.xyx*vec3(.1883,.1297,.1719));
  p+=dot(p,p.yzx+19.19);
  return fract((p.xxy+p.yzz)*p.zyx);
}
// z is the footprint of a water bead, xy its surface gradient.
vec3 beadLens(vec2 u,float t,float slide,float density,float pixel){
  vec2 key=floor(u);
  vec3 rnd=dropHash(key);
  vec2 a=fract(u)-.5-(rnd.xy-.5)*.507;
  float tick=t*(.132+.31*rnd.y)+rnd.z*16.;
  float fall=fract(tick);
  float roll=smoothstep(.32,.883,rnd.z)*slide;
  a.y+=roll*(fall*fall-.429)*.358;
  a.x+=roll*.016*sin(tick*2.07);
  float gate=smoothstep(.018,.27,fall)*(1.-smoothstep(.841,.996,fall));
  float radius=(.048+.162*rnd.x*rnd.x)*(.59+.5*gate)*density;
  a.y*=1.-.29*roll;
  float d=length(a);
  float fill=1.-smoothstep(max(.0,radius-pixel),radius+pixel,d);
  fill*=1.-smoothstep(.066,.294,pixel);
  fill*=mix(.422+.578*gate,gate,roll);
  return vec3(a*(fill/max(.046,radius)),fill);
}
// These roof extents also clip the actual rain in world.js. Use feathered
// eaves on absorbent surfaces so the rain-darkened strip has a damp inner rim.
float rainCover(vec3 p,vec3 center,vec2 halfSpan,float rise){
 vec2 clearance=halfSpan-abs(p.xz-center.xz);
 return smoothstep(-.092,.278,min(clearance.x,clearance.y))*(1.-smoothstep(-rise,.079,p.y-center.y));
}
float rainOpen(vec3 p){
 float house=rainCover(p,vec3(-17.8,1.62,-43.),vec2(5.24,8.14),.17);
 // Only the upper roof is carried off. The slab below the broken room remains.
 house=max(house,(1.-smoothstep(6.14,9.64,seconds5))*rainCover(p,vec3(-17.8,5.88,-43.),vec2(5.29,8.33),.19));
 float clinic=rainCover(p,vec3(22.,-4.36,-49.),vec2(5.36,8.168),.178);
 float refuge=rainCover(p,vec3(-16.71,.78,-114.),vec2(3.376,2.056),.22);
 float pump=rainCover(p,vec3(5.18,-1.795,23.95),vec2(9.956,5.857),.18);
 float service=rainCover(p,vec3(19.83,-1.813,15.77),vec2(6.21,2.059),.19);
 float passage=rainCover(p,vec3(2.37,-2.801,27.326),vec2(8.338,2.473),.201);
 return 1.-max(max(house,clinic),max(max(passage,refuge),max(service,pump)));
}
// Each depression reflects expanding micro-waves tied to a physical impact
// point. Rings collapse smoothly once their wavelength is sub-pixel.
vec3 rainRing6(vec2 uv,float tempo,float px){
  vec2 tile=floor(uv);
  vec3 offsets=dropHash(tile);
  float sequence=clock*(.713+.782*offsets.g)*tempo+offsets.r*134.;
  float t=fract(sequence);
  vec3 hit=dropHash(tile+floor(sequence)*vec2(.139,1.541));
  vec2 q=fract(uv)-.5-(hit.rg-.5)*.38;
  q.x+=.04*q.y+.011*hit.b*t;
  q.y*=.98+.079*offsets.g;
  float r=length(q);
  float front=r-t*(.284+.146*hit.b)-.011;
  float span=.012+.426*px;
  float arc=exp(-sq(front/span))-.721*exp(-sq((front+.04)/span))+.448*exp(-sq((front+.081)/span));
  float damp=smoothstep(.0,.077,t)*(1.-smoothstep(.238,.723,t))*(1.-smoothstep(.018,.116,px));
  float splash=exp(-49.*r-11.*t)*(.62+.513*hit.b);
  return vec3((q/(r+.008))*(arc*damp),max(0.,arc)*damp+.661*splash);
}
float drizzle(float stormAmount){
 return smoothstep(.078,.857,stormAmount);
}
// Contact angle controls sheeting. Copper, exposed steel and stone take
// different amounts of rain. The film collects on the windward side first.
vec4 rainCoat(vec3 p,vec3 N,vec3 b,vec2 st,float porosity,float exposure,float depth,out float speck){
 float weather0=drizzle(storm);
 float onset=exposure*(.191+.809*weather0);
 float up=smoothstep(-.49,.845,N.y);
 float side=smoothstep(-.42,.664,dot(N,vec3(.927,.233,.262)));
 float incident=sat(.826*up+.377*side*weather0+.168);
 float back=1.-smoothstep(-.88,-.16,N.y);
 vec3 r=texture2D(mist,st*vec2(3.17,.752)+.129).rgb;
 vec3 pattern=texture2D(mist,st*vec2(7.19,1.427)+r.rg*.037).rgb;
 float run=smoothstep(.512,.693,r.g*.418+pattern.r*.749);
 float damp=sat((.393+.38*r.b+.481*pattern.g+.356*run)*onset);
 float film=incident*damp*(1.-.848*back);
 film*=.891+.109*smoothstep(.219,.72,1.-porosity);
 float slide=(1.-abs(N.y))*weather0;
 // Fixed material UVs keep droplets attached to moving objects.
 vec2 uv=st*42.57;
 float px=max(.012,.462*max(length(dFdx(uv)),length(dFdy(uv))));
 vec3 lens=vec3(0.);
 if(depth<8.&&px<.296&&exposure>.01){
   lens=beadLens(uv,clock,slide,.67+.417*weather0,px);
   #ifndef MOBILE
   lens+=beadLens(mat2(.8,.6,-.6,.8)*uv*1.911,clock*.717,slide,.981,px*1.911)*.74;
   #endif
 }
 float beads=sat(onset*incident)*(.61+.392*(1.-porosity));
 speck=lens.z*beads;
 vec3 longN=normalize(mix(b,N,film*(.781-.42*porosity)));
 vec3 T=abs(N.y)>.796?vec3(1.,0.,0.):normalize(cross(N,vec3(0.,1.,0.)));
 vec3 B=normalize(cross(T,N));
 float w=step(.18,run)*slide;
 float thread=w*.023*sin(9.17*clock+st.y*37.+7.*pattern.b)*film;
 b=normalize(longN+(lens.x*T+lens.y*B)*.692*beads+T*thread);
 return vec4(b,film);
}
vec3 clearWater(vec3 p,vec3 n,vec3 V,float coat,float droplets,float rough,float dayVis,float torch,float shade){
 float F=pow(1.-sat(dot(n,V)),4.3);
 vec3 R=reflect(-V,n);
 float bank=smoothstep(-.209,.218,R.y);
 vec3 sky=mix(vec3(.58,.702,.767),vec3(.142,.197,.249),storm)+flash*.483;
 float e=1.-rough*.67;
 float S=pow(sat(dot(R,solar)),mix(282.,43.,rough));
 float wet=coat*(.134+.635*F)*e;
 vec3 col=sky*shade*wet*(.152+.848*bank);
 float T=dot(R,normalize(lamp-p));
 float optic=pow(sat(T),159.)*1.47+pow(sat(T),26.)*.209;
 col+=vec3(.931,.872,.736)*(S*dayVis*1.231+torch*optic)*(.268*coat+.74*droplets);
 return col+droplets*sky*(.044+.59*F)*bank;
}
`;var qo=`
float ridgeBed(vec2 p){
 float s=-p.y;
 float road=-5.55-.94*smoothstep(83.,104.,s)+5.59*(1.-smoothstep(-5.,48.,s));
 float spur=smoothstep(16.,34.,s)*(1.-smoothstep(52.,68.,s));
 float hill=smoothstep(2.2,13.1,-p.x)*mix(1.71,3.67,spur);
 float valley=smoothstep(4.,15.,p.x)*(1.57+4.01*smoothstep(6.,29.,s));
 return road+hill-valley;
}
// A vertex approximation for the distant straw and smaller debris.
float blowingMist(vec3 pos,vec3 eye,float range){
 vec3 q=eye+(pos-eye)*min(.63,15.2/max(.1,range));
 vec2 flow=q.xz+clock*vec2(4.18,-1.31);
 float rel=q.y-ridgeBed(q.xz);
 vec3 n=texture2D(mist,vec2(.046*flow.x+.017*flow.y+.057*rel,.074*flow.y-.032*flow.x+.152*rel)).rgb;
 float a=rel-.77-1.26*(n.b-.431);
 float gate=smoothstep(1.,12.,range)*smoothstep(-15.,24.,-q.z);
 float signal=smoothstep(.277,.767,n.r*.611+.53*n.g);
 return gate*exp(-.317*a*a)*(.107+.442*signal);
}`,po=qo+`
vec3 stormAir(vec3 col,vec3 worldPos,float dist){
 vec3 ray=(worldPos-cameraPosition)/max(dist,.01);
 float scatter=0.,light=0.;
 // Use fixed distances for all the rays of each eye. Avoid the swimming
 // textures produced by evaluating the fog at a fraction of object depth.
 #ifdef MOBILE
 const int count=4;
 const float span=1.41;
 #else
 const int count=6;
 const float span=1.;
 #endif
 for(int j=0;j<count;j++){
    float z=float(j)*span;
    float start=1.4+z*(1.984+1.217*z);
    float finish=1.4+(z+span)*(1.984+1.217*(z+span));
    if(dist<=start)break;
    float depth=min(dist,finish)-start;
    vec3 q=cameraPosition+ray*(start+.534*depth);
    float s=-q.z;
    float h=q.y-ridgeBed(q.xz);
    vec2 field=q.xz+vec2(4.82,-1.45)*clock;
    vec2 uv=vec2(field.x*.0278+field.y*.0125+.048*h,field.y*.071-field.x*.017-.093*h);
    vec3 n=texture2D(mist,uv).rgb;
    vec2 w=vec2(.061*field.x-.033*field.y+.116*h,.138*field.y+.028*field.x+.132*h);
    vec3 wisps=texture2D(mist,w+vec2(.139,-.217)*n.gb+vec2(clock*.057,.021*clock)).rgb;
    float rise=1.89*(n.g-.404)+1.23*(wisps.g-.487);
    float y=h-.592-rise;
    float atFoot=exp(-y*y*.331);
    float pulse=smoothstep(.336,.698,n.g*.345+wisps.b*.33+n.r*.429);
    float shreds=smoothstep(.361,.68,n.b*.593+wisps.r*.445);
    float body=(.058+.41*atFoot)*pulse+.073*shreds+.39*atFoot*shreds*shreds;
    body*=smoothstep(-24.,24.,s)*(1.-.72*smoothstep(17.,31.,abs(q.x)));
    float d=depth*body;
    scatter+=d;
    light+=d*(.29+.587*wisps.g+.148*atFoot);
 }
 float veil=1.-exp(-.058*scatter);
 float low=1.-smoothstep(.017,.36,abs(ray.y));
 vec3 tint=mix(vec3(.388,.388,.36),vec3(.143,.185,.218),storm);
 tint+=flash*vec3(.27,.293,.336);
 tint*=.637+.247*low+.49*light/(scatter+.03);
 return mix(col,tint,min(.512,veil));
}
vec3 weatherVeil(vec3 c,vec3 p,float d,float flicker) {
 // Retain separation between the far valley, concrete shell and nearby bank.
 vec3 fog=mix(vec3(.461,.517,.531),vec3(.055,.087,.115),storm);
 float amount=1.-exp(-mix(.00264,.0108,storm)*min(d,1100.));
 fog+=flash*vec3(.193,.236,.276)+flicker*vec3(.024,.041,.054);
 c+=storm*(.039+flicker*.027)*vec3(.292,.453,.583)*smoothstep(.001,.11,length(c));
 c=mix(c,fog,amount);
 if(storm>.013&&d>1.4)c=mix(c,stormAir(c,p,d),storm);
 return c;
}

vec3 distantHills(vec3 col,vec3 p,float d) {
 vec2 q=p.xz*.0019;
 vec3 a=texture2D(mist,q).rgb;
 vec3 b=texture2D(mist,q*9.8).rgb;
 float rows=texture2D(mist,q*vec2(34.7,10.2)+b.r*.07).g;
 vec3 pine=vec3(.239,.304,.323)*(.63+.43*a.g+.31*b.g+.19*rows);
 float veil=smoothstep(130.,900.,d);
 pine=mix(pine,vec3(.459,.523,.55),.66*veil);
 return mix(col,pine,smoothstep(105.,286.,d)*.86);
}
`;import*as Ge from"./lib/three.module.min.js";var Xe={mirrorPass:{value:0},poolView:{value:null},poolProjection:{value:new Ge.Matrix4},reflectionWeight:{value:0}},ot=new Ge.PerspectiveCamera(112,1.28,.041,1200),gt=new Ge.Vector3,ca=new Ge.Vector3(1e4,0,0),la=new Ge.Vector3,Vt=new Ge.Vector3,os=new Ge.Vector3,$t=new Ge.Plane,Kt=new Ge.Vector4,as=new Ge.Vector4,wo=new Ge.Vector3(0,1,0),fa=new Ge.Vector3,rs={},da=-2,pa;function ss(){da=-2,pa=void 0,Xe.reflectionWeight.value=0}function ga(e,t,o,a,l,r,i,m,B){let n=l>0,f=e.xr.isPresenting,c=n?"road":"pool",p=pa!==a,s=r||f,x=s?n?416:576:n?836:1024,g=Math.round(s?x/1.28:x*.581);gt.copy(i.head),Vt.set(0,0,-1).applyQuaternion(i.view);let v=-gt.z;if(n&&(Math.abs(gt.x-a.center(v))>9.6||Vt.y>.53)||!n&&(gt.y<Mt-.27||Vt.y>.73)){Xe.reflectionWeight.value=0;return}let w=m-da,d=n?s?.177:.054:s?.108:.016,h=gt.distanceToSquared(ca)<(s?.169:.01)&&la.dot(Vt)>(s?.951:.999),A=gt.distanceToSquared(ca)<.001&&la.dot(Vt)>.99981,b=n&&s&&h&&a.sun.updated()&&w<(A?.49:.21);if(!p&&w>=0&&(b||h&&w<d||s&&w<(n?.086:.054)||s&&A&&w<(n?.46:.249))){Xe.poolView.value&&(Xe.reflectionWeight.value=1);return}da=m,pa=a,ca.copy(gt),la.copy(Vt);let z=rs[c];if(z||(z=rs[c]=new Ge.WebGLRenderTarget(x,g,{depthBuffer:!0})),z.width!==x&&z.setSize(x,g),n){let L=Math.max(-32,Math.min(146,v-Vt.z*3.9)),k=a.center(L),I=(a.altitude(L+1.91,a.center(L+1.91))-a.altitude(L-1.91,a.center(L-1.91)))/3.82;wo.set(0,1,I*.84).normalize(),fa.set(k,a.altitude(L,k)-.074,-L)}else wo.set(0,1,0),fa.set(0,Mt-.313,0);if($t.setFromNormalAndCoplanarPoint(wo,fa),$t.distanceToPoint(gt)<.04){Xe.reflectionWeight.value=0;return}gt.addScaledVector(wo,-2*$t.distanceToPoint(gt)),Vt.reflect(wo).add(gt),os.set(0,1,0).applyQuaternion(i.view).reflect(wo),ot.position.copy(gt),ot.up.copy(os),ot.lookAt(Vt),ot.updateMatrixWorld(!0),ot.fov=f?113:Math.min(120,o.fov*1.13),ot.aspect=f?1.19:o.aspect,ot.updateProjectionMatrix(),Xe.poolProjection.value.multiplyMatrices(ot.projectionMatrix,ot.matrixWorldInverse),$t.applyMatrix4(ot.matrixWorldInverse),Kt.set($t.normal.x,$t.normal.y,$t.normal.z,$t.constant);let Q=ot.projectionMatrix.elements;as.set((Math.sign(Kt.x)+Q[8])/Q[0],(Math.sign(Kt.y)+Q[9])/Q[5],-1,(1+Q[10])/Q[14]);let y=Kt.dot(as);if(Math.abs(y)<1e-5){Xe.reflectionWeight.value=0;return}Kt.multiplyScalar(2/y),Q[2]=Kt.x,Q[6]=Kt.y,Q[10]=Kt.z+1,Q[14]=Kt.w,ot.projectionMatrixInverse.copy(ot.projectionMatrix).invert();let u=[],C=L=>{L?.visible&&(u.push(L),L.visible=!1)};n?(C(a.actors.Asphalt),C(a.grass.holder),C(a.verge.group),C(a.rain),C(a.actors.Heath),C(a.actors.Scree),s&&(C(a.actors.fleet),C(a.actors.scarp),C(a.actors.Settlement),C(a.actors.Loam))):C(a.actors.Surface),C(B);let E=e.getRenderTarget(),P=e.xr.enabled;Xe.poolView.value=null,Xe.reflectionWeight.value=0;try{Xe.mirrorPass.value=n?1:0,e.xr.enabled=!1,e.setRenderTarget(z),e.render(t,ot)}finally{Xe.mirrorPass.value=0,e.setRenderTarget(E),e.xr.enabled=P;for(let L of u)L.visible=!0}Xe.poolView.value=z.texture,Xe.reflectionWeight.value=1}import*as ns from"./lib/three.module.min.js";var b1=Array.from({length:8},()=>new ns.Vector4(0,0,-90,0)),ua=0;function ma(e,t,o,a){b1[ua].set(e,t,o,a),ua=(ua+1)%b1.length}function is(){for(let e of b1)e.z=-90}var cs={ripples:{value:b1}},ha=`
uniform vec4 ripples[8];
uniform float reflectionWeight;
uniform sampler2D poolView;
uniform mat4 poolProjection;
vec3 liveWater(vec2 p,float speed,float duration){
 vec2 normalDelta=vec2(0.);float froth=0.;
 for(int i=0;i<8;i++){
  vec4 wave=ripples[i];
  float age=clock-wave.z;
  if(age>=0.&&age<duration){
   vec2 delta=p-wave.xy;
   float d=length(delta);
   float edge=d-speed*age+.008*sin(dot(delta,vec2(5.733,3.24))+age*2.1);
   float strength=wave.w*(1.-smoothstep(.09,duration,age))/(1.+1.6*d);
   float amplitude=exp(-abs(edge)*7.6)+.39*exp(-abs(edge+.226)*10.6);
   float train=(.731*cos(35.*edge-.72*age)+.291*sin(63.*edge+age*4.71))*amplitude;
   normalDelta+=(delta/(.013+d))*strength*train;
   froth+=strength*(exp(-abs(edge)*28.)*.33+exp(-13.*d-4.*age));
  }
 }
 return vec3(normalDelta,froth);
}
vec3 reflection(vec3 base,vec3 point,vec2 offset,float weight){
 if(reflectionWeight<.01)return base;
 vec4 clip=poolProjection*vec4(point,1.);
 vec2 uv=clip.xy/max(.001,clip.w)*.5+.5+offset;
 float edge=1.-smoothstep(.395,.498,max(abs(uv.x-.5),abs(uv.y-.5)));
 return mix(base,texture2D(poolView,clamp(uv,.002,.998)).rgb,weight*edge*reflectionWeight*step(.0,clip.w));
}
vec2 windWave(vec2 g){
 return texture2D(mist,g*.341+clock*vec2(.025,.017)).gb+texture2D(mist,g*.61-clock*vec2(.013,.031)).rg-1.;
}`,ls=`
void main(){
 vec3 V=normalize(cameraPosition-P);
 float d=length(P-cameraPosition);
 vec2 rel=P.xz-vec2(-1.34,-7.82);
 float r=length(rel);
 vec3 sweep=liveWater(P.xz,1.12,2.65);
 vec2 bump=windWave(P.xz);
 // Two slightly different fall periods keep the impact from making a perfect target.
 vec2 jitter=.029*vec2(sin(clock*3.26),sin(clock*2.09-.4));
 float rangeA=length(rel+jitter)+.021*bump.y+.016*sin(7.39*rel.x+rel.y*2.29+clock*.704);
 float rangeB=length(rel-1.43*jitter)+.017*bump.x;
 float ring=(.691*cos(24.8*rangeA-clock*9.43)+.419*sin(32.53*rangeB-clock*13.4))*
    exp(-.866*r)*(.812+.188*sin(clock*2.49-.69*r));
 float sideReturn=length(P.xz-vec2(-3.01,-7.829));
 ring+=.132*sin(28.*sideReturn-9.43*clock)*exp(-1.267*(sideReturn-.821));
 // Dampen subpixel wave trains before shading in the two XR eye buffers.
 ring*=1.-smoothstep(.052,.178,fwidth(r));
 vec2 dir0=rel/(r+.002);
 vec2 sl=bump*.043+sweep.xy*.163+dir0*ring*.082;
 vec3 R=reflect(-V,normalize(vec3(sl.x,1.,sl.y)));
 float fres=.065+.83*pow(1.-sat(dot(V,normalize(vec3(sl.x,1.,sl.y)))),4.);
 vec3 roomMin=vec3(-4.8,-1.55,-17.14),roomMax=vec3(4.8,6.91,1.93);
 vec3 q=(mix(roomMin,roomMax,step(vec3(0.),R))-P)/(R+vec3(.000001));
 vec3 hit=P+R*min(q.x,min(q.y,q.z));
 float light=exp(-sq(hit.x*.62)-sq((hit.y-5.8)*.7))*sat(-R.z*5.);
 float warm=exp(-sq((hit.z+7.5)*.68)-sq((hit.y-2.1)*.46))*smoothstep(.2,.9,-R.x);
 vec3 env=vec3(.105,.167,.164)+vec3(.81,.98,.98)*light+vec3(.88,.338,.089)*warm;
 env=reflection(env,P,sl*.43,.94);
 float skylight=.269+.731*day+.394*flash;
 vec3 base=vec3(.014,.052,.057)*skylight;
 float caustics=pow(sat(.51+.42*bump.x+.14*ring),3.);
 float shallow=1.-smoothstep(4.36,6.89,-P.z);
 float shimmer=pow(sat(dot(R,normalize(vec3(-1.34,3.4,-7.82)-P))),260.);
 float side=exp(-sq((abs(P.x)-2.19)*5.4));
 vec3 c=mix(base+vec3(.03,.093,.082)*(caustics+shallow*.54+side*.39),env*vec3(.83,.959,.971),.193+.77*fres);
 c+=vec3(.59,.87,.876)*(.287*shimmer+.49*exp(-r*7.)+.052*ring+.391*sweep.z);
 c*=.57+.43*skylight;
 float shaft=exp(-sq(P.x*.51)-sq((P.z+10.88)*.424));
 float rayBeam=exp(-sq((P.x+1.32)*3.99)-sq((P.z+7.763)*.531));
 // The diffuse window occupies a strip of the disturbed surface. Bright arcs
 // on crests narrow when the eye approaches the plane of the water.
 float backscatter=abs(dot(V.xz,dir0));
 float broken=sat(.78+.84*bump.x+.46*bump.y+.21*sin(4.8*rel.x-3.17*rel.y+clock*1.46));
 float crest=max(0.,ring-.009)*(.494+.591*backscatter+.144*bump.x)*(.58+.54*broken);
 crest*=.453+.547*smoothstep(.72,4.77,d);
 float bounce=pow(sat(.57+.43*dir0.y),2.);
 c+=vec3(.674,.949,.947)*(.084*shaft+.278*rayBeam*(.181+.077*bounce+.35*ring)
       +crest*(.31+.14*fres+.211*bounce)+.113*rayBeam*abs(ring))*skylight;
 c+=vec3(.48,.71,.69)*abs(sweep.x+sweep.y)*.16;
 float lamp=localBeam(P);
 c+=vec3(.169,.237,.189)*lamp+redLight(P,vec3(0.,1.,0.))*.64;
 c=mix(c,vec3(.091,.154,.151)*skylight,1.-exp(-d*.018));
 // Keep the optically deep core. Only the submerged steps and coping
 // transmit light, with a grazing Fresnel response at the water line.
 float shoal=max(1.-smoothstep(4.33,6.16,-P.z),smoothstep(11.68,13.51,-P.z));
 float transmission=(.254+.337*shoal)*shoal*(1.-sat(fres*1.45))*(.915+.135*bump.x);
 c+=torchAir(worldPoint(P),worldPoint(cameraPosition))*.64;
 c+=vec3(.085,.051,.026)*slabLight(cameraPosition,P,vec3(-4.728,2.278,-7.44),vec2(.027,.218),vec2(.416,-.062),2.35);
 gl_FragColor=vec4(film(c),1.-transmission);
}`;import*as kt from"./lib/three.module.min.js";var Oe=`
// A wind wave propagates from the uphill bank into the valley.
// Local delay, turbulence and elasticity are evaluated in metres, once for both eyes.
vec3 fieldWind(vec2 xz,float time,float t){
 vec2 pull=vec2(-11.,-51.)-xz;
 float radius=length(pull);
 vec2 inward=pull/(radius+2.);
 float wave=t-.029*radius-.023*xz.x;
 float onset=smoothstep(.38,4.4,wave);
 float phase=dot(xz,vec2(.179,-.088));
 float cyclic=sin(phase+time*1.641)+.46*sin(phase*2.7+time*3.48);
 float pulses=sin(wave*3.18+phase*.118);
 // The authored onset clock saturates. The wind itself never does.
 float mature=smoothstep(8.6,15.2,t);
 float passing=time*1.644-.029*radius+phase*1.147;
 float gustTrain=.628+.211*sin(passing)+.171*cos(.61*passing+phase)+.144*sin(4.184*time+1.64*phase);
 float squall=onset*mix(.514+.207*sin(wave*1.34)+.136*pulses+.132*cyclic,gustTrain+.084*cyclic,mature);
 float peak=onset*(1.-smoothstep(7.6,14.3,t));
 vec2 dir=vec2(-.87+.96*inward.x+.51*inward.y,-.16+.93*inward.y-.53*inward.x);
 dir/=max(.62,length(dir));
 dir+=vec2(dir.y,-dir.x)*mature*(.226*sin(time*1.29+phase*.597)+.184*cos(passing*.79));
 float chatter=.6*sin(4.73*time+phase*4.81)+.4*cos(6.11*time+phase);
 vec2 breeze=vec2(-.051-.057*cyclic,.03*chatter+.019*cyclic);
 return vec3(dir*max(.0,squall+.286*peak)+breeze,onset);
}
// Directional channel of the crown mask receives the deflection at the
// estimated branch casting the shadow. The ground-contact channel is fixed.
vec2 penumbraUV(vec2 xz,vec2 gust,float onset){
  vec2 shift=gust*(.378+1.038*onset);
  return (xz-shift+vec2(136.,202.))/vec2(272.,310.);
}
vec3 treeWind(vec3 p,float progress,float leaves,float time,float t){
  float k=clamp(progress,0.,1.08);
  vec3 force=fieldWind(p.xz,time,t);
  float power=clamp(length(force.xy),.0,1.19);
  vec2 shift=force.xy*k*k*(1.38+1.36*force.z);
  shift+=force.xy*leaves*(.066+.146*force.z);
  p.xz+=shift;
  p.y-=k*k*k*(.246*power+.193*power*power)*force.z;
  p.y+=leaves*(.032+.042*force.z)*sin(time*4.41+p.z*1.4+p.x*2.13);
  return p;
}`,yi=Oe+`
uniform float clock,storm,flash,seconds5,age5,day;
attribute vec4 launch;
attribute vec4 angular;
attribute vec3 shade;
varying vec3 tint;
void main(){
 float seed=angular.w;
 float age=age5-launch.w;
 vec3 pivot=launch.xyz;
 float branch=step(.99,shade.z);
 float needle=step(.99,shade.y);
 float cycle=1.-max(needle,branch);
 float youthful=mod(max(0.,age),6.9+seed*4.3);
 if(cycle>.5&&age>=0.)age=youthful;
 if((age<0.&&branch<.5)||age>11.9){
   gl_Position=vec4(2.,2.,2.,1.);tint=vec3(0.);return;
 }
 float t=max(0.,age);
 vec3 n=fieldWind(pivot.xz,clock,seconds5);
 vec2 R=vec2(-11.,-51.)-pivot.xz;
 float distance0=length(R);
 vec2 D=R/(distance0+1.);
 vec2 arc=vec2(D.y,-D.x);
 float z=sin(5.3*seed+1.81*t+dot(pivot.xz,vec2(.186,.113)));
 float turn=sin(t*(.88+.29*seed))+.142*z;
 float drift=(1.-exp(-t*.76))*(4.6+seed*9.4);
 if(branch>.5)pivot=treeWind(pivot,shade.y,1.,clock-t,min(seconds5,launch.w));
 float f=smoothstep(0.,.61,t);
 vec2 flow=(D*.81+vec2(-.51,-.066))*t*drift;
 flow+=arc*turn*t*(2.1+4.6*seed)*f;
 float drag=.72+.83*seed;
 pivot.xz+=flow*drag;
 float lift=1.27*t*t+(.8+seed*2.3)*t+z*1.41*f;
 lift*=1.-branch*.411;
 pivot.y+=lift;
 float rotation=angular.z*1.71+t*(1.73+seed*5.9+needle*3.2);
 vec3 axis=normalize(vec3(angular.xy,sin(7.17*seed)+.01));
 vec3 q=position;
 float c=cos(rotation),s=sin(rotation);
 q=q*c+cross(axis,q)*s+axis*dot(axis,q)*(1.-c);
 float scale=branch>.5?1.:smoothstep(.0,.36,t);
 // Large chunks cross once. During the residual gusts only splinters and fine grit recirculate.
 scale*=1.-cycle*(.74-.293*seed)*smoothstep(6.26,11.65,age5-launch.w);
 scale*=1.-cycle*smoothstep(5.3+seed*4.3,6.76+seed*4.3,t);
 vec3 p=pivot+q*scale;
 float dist=length(cameraPosition-p);
 vec3 col=mix(vec3(.44,.332,.179),vec3(.139,.104,.091),step(.51,seed));
 col=mix(col,vec3(.149,.184,.103),needle);
 col=mix(col,vec3(.153,.117,.087),branch);
 col*=shade.x*(1.+.356*c)*(.245+.801*day+.771*flash);
 vec3 haze=mix(vec3(.466,.518,.53),vec3(.069,.094,.121),storm)+flash*.31;
 tint=mix(haze,col,exp(-dist*mix(.00267,.026,storm)));
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;function fs(e,t,o,a){let l=new kt.BufferGeometry,r=[],i=[],m=[],B=[],n=[],f=782341,c=()=>(f=Math.imul(f,1664525)+1013904223>>>0)/4294967296;function p(v,w,d,h,A,b=0,z=0){let Q=[c()-.5,c()-.5,c(),c()],y=r.length/3,u=.47+c()*.39,C=.51+c()*.45;for(let[E,P,L,k]of[[-.5,-.5,-.53,.72],[.5,-.5,-.5,1],[.5,.5,-.41,.83],[-.5,.5,-.56,.67],[-u,-C,.5,.92],[C,-u,.46,.87],[.5,.39,.5,1.1],[-.5,.51,.5,1]])r.push(E*d,P*h,L*A),i.push(...v,w),m.push(...Q),B.push(k,b===1?1:z,b===2?1:0);for(let E of[0,1,2,0,2,3,4,6,5,4,7,6,0,5,1,0,4,5,1,5,6,1,6,2,2,6,7,2,7,3,3,7,4,3,4,0])n.push(y+E)}for(let v of e){let{x:w,z:d,h,y:A}=v;if(Math.abs(w)>67||d<-156||d>28)continue;let z=3.03+Math.hypot(w+11,d+51)*.036+c()*3.8+.017*w,Q=.32+.47*c();p([w,A+12*h*Q,d],z,.016+.052*c(),.031+.039*c(),.41+1.41*c(),2,Q);let y=Z?3:6;for(let u=0;u<y;u++){let C=.27+.689*c();p([w+(c()-.5)*2.38,A+12*h*C,d+(c()-.5)*2.32],z-.74+c()*3.79,.026+.086*c(),.009,.078+.26*c(),1)}}for(let v=0;v<(Z?1510:3130);v++){let w=c()*167-23,d=o(w)+(c()-.5)*28;if(w>31&&w<55&&d<-6.18||w<-5.89&&d>5.1)continue;let h=t(w,d);if(!Number.isFinite(h))continue;let A=.87+Math.hypot(d+11,51-w)*.033+.027*d+c()*6.1,b=c();p([d,h-.013,-w],A,.012+b*.061,.006+.032*c(),.038+b**3*.468)}let s=(v,w,d)=>l.setAttribute(v,new kt.Float32BufferAttribute(w,d));s("position",r,3),s("launch",i,4),s("angular",m,4),s("shade",B,3),l.setIndex(n);let x=se({side:kt.DoubleSide,uniforms:a,vertexShader:yi,fragmentShader:"varying vec3 tint;void main(){gl_FragColor=vec4(tint,1.);}"}),g=new kt.Mesh(l,x);if(g.frustumCulled=!1,Z){let v=[],w=[],d=[];for(let z=0;z<n.length;z+=36){let Q=n[z];(B[Q*3+2]>.99?w:B[Q*3+1]>.99?d:v).push({i:z,at:i[Q*4+3]})}v.sort((z,Q)=>Q.at-z.at),d.sort((z,Q)=>z.at-Q.at);let h=new l.index.array.constructor(n.length),A=v.concat(w,d),b=0;for(let z=0;z<A.length;z++){let Q=A[z].i;for(let y=0;y<36;y++)h[z*36+y]=n[Q+y];b=Math.max(b,A[z].at+11.91)}l.setIndex(new kt.BufferAttribute(h,1)),g.onBeforeRender=()=>{let z=a.age5.value;if(z>b){l.setDrawRange(0,36*v.length);return}let Q=0,y=v.length;for(;Q<y;){let E=Q+y>>1;v[E].at>z+.001?Q=E+1:y=E}let u=0,C=d.length;for(;u<C;){let E=u+C>>1;d[E].at<=z+.001?u=E+1:C=E}l.setDrawRange(36*Q,36*(v.length+w.length+u-Q))}}return g}var xo=`
vec2 burnAndGrow(vec2 xz,float grain6){
 vec3 mask6=textureLod(mist,xz*vec2(.029,.036)+vec2(.15,.587),1.69).rgb;
 vec3 small6=textureLod(mist,mat2(.86,-.506,.506,.86)*xz*vec2(.184,.258),1.9).rgb;
 float root6=.62*mask6.x+.287*small6.y+.093*grain6;
 float green6=smoothstep(.481,.746,root6+.227*(grain6-.47));
 float scar6=smoothstep(.553,.769,.67*mask6.g+.183*small6.z+.139*grain6+.057*mask6.x);
 // Blackened tufts on the lee side of a dry embankment. Grass retains
 // a trace of olive pigmentation on the parts that escaped the scorch.
 return vec2(green6*(1.-scar6),scar6);
}
vec3 colourStand(vec2 habitat6,float tip){
 vec3 summer6=mix(vec3(.482,.839,.673),vec3(.634,.959,.683),tip);
 vec3 fired6=mix(vec3(.17,.203,.238),vec3(.337,.334,.319),tip);
 vec3 hue6=mix(vec3(1.014,.989,.987),summer6,habitat6.x);
 return mix(hue6,fired6,habitat6.y);
}
`;var va=`
vec3 washout6(vec3 old,vec3 V,float d,float sun,float beam){
   float band=abs(U.y);
   if(band<2.57||band>3.988||d>39.)return old;
   vec2 p=vec2(-P.z,P.x);
   vec3 w=texture2D(weather,p*.894).rgb;
   vec3 tail=texture2D(weather,vec2(.173*p.x,.663*p.y)+.383).rgb;
   vec2 cells=mat2(.86,.51,-.51,.86)*p*.998+vec2(.67,.855);
   #ifdef PAVEMENT
     vec3 drift=texture2D(aggregate,cells).rgb;
     vec2 grain=texture2D(nAggregate,cells).rg;
   #else
     vec3 drift=texture2D(skin,cells).rgb;
     vec2 grain=texture2D(relief,cells).rg;
   #endif
   float lay=drift.g-.216;
   float scallop=.251*(w.r-.492)+.373*(tail.b-.478)+.188*lay;
   float reach=band-3.10;
   float facing=reach>.0?1.:-1.;
   float spread=sat(.514+facing*scallop*2.1);
   float inner=.11+.338*(1.-spread);
   float outer=.109+.56*spread;
   float blend=1.-smoothstep(.048,.097+(reach<.0?inner:outer),abs(reach));
   blend*=1.-smoothstep(17.,39.,d);
   vec3 seeds=texture2D(duff,vec2(p.x*.639,p.y*.737)+vec2(.092,.263)).rgb;
   vec3 moss=texture2D(sward,(vec2(P.x,-P.z)+50.)/vec2(100.,210.)).rgb;
   float stain=smoothstep(-.197,.34,reach+scallop+.074*seeds.b);
   float brash=seeds.g*(.77+.56*tail.r);
   float grit=smoothstep(.224,.368,drift.r-.079*w.r+.132*seeds.b);
   vec3 tar=vec3(.574,.551,.523)*drift*(.61+.41*tail.g+.24*grit);
   vec3 mud=vec3(.916,.739,.539)*drift*(.706+.409*tail.r);
   vec3 pigment=mix(tar,mud,stain);
   pigment*=1.-.54*seeds.r;
   pigment+=vec3(.119,.123,.127)*grit*sat(.44+grain.x-grain.y);
   pigment=mix(pigment,vec3(.472,.344,.193)*(.522+.87*w.b),sat(brash));
   pigment+=vec3(.243,.216,.174)*seeds.b;
   vec2 sl=mat2(.86,-.51,.51,.86)*(grain-.5)*1.119;
   // The bevel is small relative to the wavelength of the road camber.
   // Avoid screen-space derivatives of a partial tile at the exact UV split.
   vec3 n=normalize(vec3(sl.y,1.,-sl.x));
   float damp=sat(.671-.31*stain+.91*storm-.419*lay+.45*(w.g-.51)-.28*grit);
   vec3 light=mix(vec3(.548,.61,.698),vec3(.175,.206,.241),storm)*(.95-.27*moss.g-.39*moss.r);
   light+=vec3(1.08,1.01,.854)*sun*sqrt(sat(dot(n,solar)))*(1.-.61*moss.b);
   light+=vec3(1.23,1.17,1.04)*beam+flash*.63;
   vec3 edge=pigment*(1.-.213*damp)*light;
   vec3 refl=reflect(-V,n);
   float gloss=pow(sat(dot(refl,normalize(lamp-P))),28.);
   float grazing=pow(1.-sat(dot(n,V)),3.);
   edge+=damp*(vec3(.021,.028,.031)*(.27+day+.84*beam)*(.19+grazing*2.1)
       +vec3(.213,.209,.193)*gloss*beam+sun*.104*pow(sat(dot(refl,solar)),47.));
   return mix(old,edge+redLight(P,n)*.55,blend);
}
`;var ds=`
uniform vec2 circuit;
vec3 lampTrail(vec3 source,vec3 radiance,vec3 R,float halo){
    vec3 v=source-P;
    float r2=dot(v,v);
    v*=inversesqrt(r2+.014);
    vec3 delta=v-R;
    float width=dot(vec2(-R.z,R.x),delta.xz);
    float alignment=smoothstep(.624,.889,dot(R,v));
    float narrow=width*width*328.+delta.y*delta.y*16.8;
    float lobe=(.332/(1.+narrow)+.794*exp(-narrow*1.52))*alignment;
    return radiance*lobe*(.24+.762*halo)/(1.+.0043*r2);
}
vec3 rainCity(vec3 R,float fr,float damp,float water,float rain,float sparkle,float cloud){
   float power=max(.0,R.y)*.165+.64*fr+.161;
   float glisten=power*(.361*water+.07*rain*damp)*(.34+.88*sparkle);
   vec3 track=lampTrail(red,vec3(1.,.085,.031),R,.67+fr);
   #ifndef MOBILE
   if(P.z< -18.&&P.z> -71.){
       track+=lampTrail(vec3(-12.17,1.68,-39.27),vec3(.628,.362,.146)*circuit.y,R,.71);
       track+=lampTrail(vec3(-12.17,1.98,-46.91),vec3(.675,.437,.176)*circuit.x,R,.73);
   }
   #endif
   if(storm>.09&&P.z< -6.&&P.z> -96.){
     for(int j=0;j<2;j++){
        vec4 spark=arcHeads[j],fire=hotFeet[j];
        if(fire.w>.012)track+=lampTrail(fire.xyz,vec3(1.,.326,.072)*fire.w*1.515,R,1.);
        if(spark.w>.012)track+=lampTrail(spark.xyz,vec3(.45,.683,1.)*spark.w,R,.976);
     }
   }
   vec3 roof=vec3(.089,.115,.136)*(.44+.852*cloud);
   vec3 streak=roof*(.144+.89*fr)*(.437+.652*sparkle);
   return track*glisten+streak*rain*(.253*damp+.963*water);
}
`;var ps=`
uniform sampler2D aggregate,nAggregate,duff,sward;
${va}
${ds}
vec3 pavement(vec3 V,vec3 normalBase,float d,float sun,float beamValue){
 vec2 g=U;
 vec3 macro=texture2D(weather,vec2(-P.z+P.y*.62,P.x-P.y*.47)*.0163).rgb;
 vec3 stains=texture2D(weather,g*.104).rgb;
 vec3 grains=texture2D(weather,g*.92).rgb;
 float shore=abs(g.y),lane=g.x*1.072+sign(g.y)*1.283;
 float bed=2.625+.078*sin(.725*lane)+.042*sin(2.48*lane)+.218*(stains.g-.54);
 vec2 along=vec2(lane*.119,shore*.91+.01*g.x);
 vec3 sand=texture2D(weather,along).rgb;
 float erode=(grains.b-.5)*.154+(sand.g-.553)*.265+(macro.g-.49)*.261;
 float edge=smoothstep(2.713,3.109,shore+erode);
 float trench=abs(shore-bed+erode*.647);
 float narrow=1.-smoothstep(.019,.097+.153*sand.b+fwidth(shore),trench);
 float drainage=narrow*(.495+.78*sand.r);
 float shoulders=smoothstep(2.125,3.072,shore+erode);
 vec2 a=(g+vec2(.14,.76))/2.08;
 vec2 b=vec2(g.y,-g.x)/3.37+vec2(.325,.231);
 vec3 srcA=texture2D(skin,a).rgb;
 vec3 normalA=texture2D(relief,a).rgb;
 // Sub-millimetre granules get their own grazing-angle parallax, never offset the painted line.
 float micro=dot(srcA,vec3(.31,.53,.16))-.164;
 vec2 shift=vec2(-V.z,V.x)*micro*.012/(abs(V.y)+.27);
 a+=shift;
 #ifdef MOBILE
 vec3 A=srcA;
 #else
 vec3 A=texture2D(skin,a).rgb;
 #endif
 vec3 B=texture2D(detail,b).rgb;
 vec3 normalB=texture2D(nDetail,b).rgb;
 vec3 fine=texture2D(skin,a*3.83+vec2(.141,.387)).rgb;
 vec2 nFine=texture2D(relief,a*3.83+vec2(.141,.387)).xy-.5;
 float blend=smoothstep(.27,.73,.61*macro.g+.263*stains.r+.11*grains.r)*.71+.079;
 vec3 base=mix(A,B*.8,blend)*(.802+.344*macro.r);
 float value=dot(base,vec3(.262,.597,.141));
 base=mix(base,vec3(.821,.872,.943)*value,.788);
 float grit=(fine.g-.166)*(.52+.3*(1.-blend));
 float closeGrit=1.-smoothstep(5.,16.,d);
 base=max(base+grit*(.716+.327*closeGrit),vec3(.012));
 float bead=smoothstep(.211,.292,fine.g+.117*(grains.r-.44));
 base*=.934+.237*bead*closeGrit;
 base+=vec3(.067,.074,.087)*smoothstep(.273,.439,fine.r+grains.b*.043)*closeGrit;
 float shape=.326*macro.b+.784*stains.r+.052*grains.r-.583;
 float fissure=(1.-smoothstep(.0016,.007+fwidth(shape)*.51,abs(shape)))*smoothstep(.185,.52,stains.g);
 float rut=min(abs(abs(g.y)-.916),abs(abs(g.y)-2.28));
 float lower=.041*exp(-rut*rut*9.)+.015*sin(g.x*.93+g.y*.56);
 float fill=macro.g*.384+stains.r*.30+macro.b*.236+grains.r*.08+lower;
 float drift=sin(g.x*4.21+g.y*.95+clock*5.6);
 float ridges=.087*(A.r-.158)+.049*(grains.b-.495)+.147*grit;
 float waterLevel=fill-ridges+.012*storm*drift-.061+.138*drainage;
 waterLevel=mix(waterLevel,.378+.158*sand.g+.149*drainage-.821*ridges+.018*storm*drift,.77*shoulders);
 // An interrupted ribbon in the gutter persists after the crown starts to dry.
 float channelWidth=.162+.158*grains.g+.073*sand.b+.352*(sand.r-.521)+.223*(stains.b-.47);
 float runnel=1.-smoothstep(.008,max(.072,channelWidth),trench+.093*(fine.b-.147));
 float access=smoothstep(.212,.579,.431*stains.b+.481*sand.g+.21*macro.r+.146*grains.g);
 float storage=.389+.118*sand.g+.066*sand.b+.043*grains.r+.032*stains.r-.051*(1.-access);
 waterLevel=max(waterLevel,storage-.124+.174*runnel-.91*ridges+.014*storm*drift);
 float saddle=smoothstep(61.,87.,-P.z);
 // The ridge is cupped and holds rain in the wheel tracks. Shallow
 // depressions join first. Small stones and the crown remain exposed.
 waterLevel+=(.033*saddle+.028*storm)*(.79+.39*grains.g)*(1.-.61*shoulders);
 float loaf=smoothstep(.603,.726,.41*grains.g+.37*stains.g+.249*sand.r+.136*fine.b);
 waterLevel-=.119*loaf*(1.-.372*runnel)+.054*smoothstep(.181,.426,fine.g)*closeGrit*(1.-runnel*.68);
 float damp=smoothstep(.331,.571,fill+.048*drainage+.073*storm);
 float water=smoothstep(.524,.558,waterLevel)*(1.-edge);
 float margin=exp(-abs(waterLevel-.55)*76.)*(1.-edge);
 float worn=smoothstep(.367,.712,stains.g*.6+grains.g*.457+.14*(fine.b-.19));
 float stripe=smoothstep(.033,.092,fract((g.x+.84)*.121))*(1.-smoothstep(.634,.69,fract((g.x+.86)*.121)));
 float paint=1.-smoothstep(.043,.058,abs(g.y)+.022*(grains.r-.5));
 float side=1.-smoothstep(.019,.032,abs(shore-2.331)+.041*(grains.b-.45));
 base=mix(base,vec3(.576,.414,.195)*(.52+fine.g*3.),pow(worn,1.7)*(paint*stripe*.583+side*.121));
 vec3 chips=texture2D(aggregate,g*.859).rgb;
 float skirt=smoothstep(2.893,3.14,shore+erode+.26*(grains.g-.44)+.197*(chips.r-.24));
 base=mix(base,vec3(.787,.672,.537)*chips,skirt);
 float debris=smoothstep(2.153,3.075,shore+erode+.133*(chips.r-.31));
 vec3 residue=texture2D(duff,g*.753+vec2(.42,.79)).rgb;
 float dampEdge=debris*(1.-water*.933);
 base*=1.-dampEdge*(.331+.526*residue.r);
 base=mix(base,vec3(.462,.342,.182)*(.416+.883*grains.r),min(.87,1.29*residue.g*dampEdge));
 base+=vec3(.257,.237,.22)*residue.b*(.21+.79*dampEdge)*closeGrit;
 base*=mix(.87,1.07,edge)*(1.-.23*damp-.451*water)*(1.-.56*fissure);
 vec2 xy=mix(normalA.xy-.5,vec2(.5-normalB.y,normalB.x-.5),blend);
 xy=mix(xy+nFine*.246,texture2D(nAggregate,g*.859).rg-.5,skirt);
 xy+=vec2(.26*residue.g-.17*residue.r,.21*residue.b-.15*residue.r)*dampEdge;
 vec3 n=bumpNormal(normalBase,g,xy+.5,.926);
 vec3 disturbance=d<4.81?liveWater(P.xz,.874,1.16):vec3(0.);
 float castRain=drizzle(storm);
 float rx=length(fwidth(P.xz));
 float strike=castRain*(1.-smoothstep(4.,11.,d));
 vec3 rings6=vec3(.0);
 if(strike>.001&&water>.042){
   rings6=rainRing6(P.xz*4.145,2.02,rx*4.145);
   #ifndef MOBILE
   rings6+=rainRing6(mat2(.8,-.6,.6,.8)*P.xz*5.58+.194,1.84,rx*5.58)*.66;
   #endif
 }
 vec2 wave=windWave(g*.82)*(.011+storm*.021)+disturbance.xy*.08+strike*.051*rings6.xy*(.23+.774*stains.g+.26*drift);
 n=normalize(mix(n,normalBase,(.05+.21*castRain)*damp));
 float lap=cos(dot(P.xz,vec2(3.8,22.))+3.*clock+3.*grains.g)*.018*storm;
 vec3 poolNormal=normalize(vec3(.004*normalBase.x+wave.x+lap,1.,normalBase.z*.29+wave.y));
 n=normalize(mix(n,poolNormal,water*.975));
 vec3 R=reflect(-V,n);
 float fr=pow(1.-sat(dot(n,V)),3.17);
 float glint=pow(sat(dot(R,solar)),mix(31.,434.,water));
 float rough=mix(mix(.77,.289+.09*grains.g,damp),.035+.041*stains.r,water);
 vec3 shade=mix(vec3(.636,.703,.779),vec3(.172,.218,.253),storm);
 vec3 light=shade+sun*vec3(1.06,.984,.876)*sqrt(sat(dot(n,solar)))+flash*.72;
 vec3 col=base*light;
 if(debris>.031){
    vec3 rooted=texture2D(sward,(vec2(P.x,-P.z)+50.)/vec2(100.,210.)).rgb;
    col*=1.-dampEdge*sat(.233*rooted.g+.377*rooted.b*sun);
 }
 float cloudNoise=texture2D(weather,R.xz*.137/(max(0.,R.y)+.172)+vec2(.029,clock*.0027)).g;
 float bankShade=1.-smoothstep(-.039,.19,R.y);
 float sideHill=1.-.42*smoothstep(.0,.79,-R.x)*(1.-smoothstep(.16,.58,R.y));
 vec3 sky=mix(vec3(.834,.878,.909),vec3(.384,.497,.554),smoothstep(.0,.66,R.y))*(.81+.29*cloudNoise);
 sky*=sideHill;
 sky=mix(sky,vec3(.236,.281,.306),bankShade*.79);
 sky=mix(sky,vec3(.098,.124,.167)*(.75+.62*cloudNoise),storm)+flash*vec3(.51,.578,.641);
 float close=1.-smoothstep(9.,25.,d);
 vec3 reflected=reflection(sky,P,vec2(n.x-normalBase.x,n.z-normalBase.z)*.18,.89*close*water);
 float wash=water*runnel*smoothstep(1.8,2.48,shore);
 vec3 skylight=mix(vec3(.61,.739,.829),vec3(.182,.213,.244),storm)*(.79+.267*cloudNoise);
 // Broad off-axis highlights from rough water at the shallowest edge of the rut.
 float cloudy=smoothstep(.062,.39,R.y);
 // A strip of open sky remains visible across the road camber while
 // the low-angle puddles still catch the house and guardrail.
 float skyShare=sat(.096+.17*cloudy+.116*fr);
 reflected=mix(reflected,skylight,water*skyShare*(.64+.466*stains.g));
 reflected=mix(reflected,skylight,wash*(.39+.391*fr)*(.74+.42*stains.g));
 float vis=mix(.843,1.,sun);
 reflected+=vec3(.113,.134,.148)*wash*day*(.746+.438*stains.r);
 float breakInClouds=smoothstep(.065,.51,R.x-.107*R.z)*exp(-8.4*(storm-.548)*(storm-.548));
 reflected+=vec3(.134,.143,.143)*sat(R.y*4.)*breakInClouds;
 float specular=mix(.018+.18*fr,.279+.81*fr+.318*wash*(1.-fr),water)*(1.-rough*.883);
 col=mix(col,reflected*vis,sat(specular));
 col+=sun*vec3(1.,.914,.791)*glint*(.148+.621*water);
 col+=vec3(.083,.091,.098)*bead*fr*(.191+damp)*(1.-water);
 // Thin, polished rim between the black aggregate and the open reflective core.
 col+=margin*day*vec3(.121,.132,.137)*(.169+.592*fr)*(.225+.843*stains.g);
 col+=vec3(.56,.66,.69)*(.066*margin+.22*water*disturbance.z)*(day+.19);
 col+=beamValue*(base*vec3(1.39,1.32,1.28)+.38*pow(sat(dot(R,normalize(lamp-P))),61.)+.052*damp);
 float slope6=pow(sat(dot(R,normalize(lamp-P))),26.);
 col+=vec3(.108,.128,.148)*strike*water*rings6.z*(.391+.439*grains.g)*(.373+.517*beamValue+.662*flash);
 float flakes=smoothstep(.17,.387,fine.r+.073*grains.b);
 float shine=clamp(.34*grains.b+.41*stains.g+.89*flakes+.26*drift*storm,.0,1.22);
 col+=rainCity(R,fr,damp,water,castRain,shine,cloudNoise);
 col+=vec3(.126,.132,.149)*pow(sat(dot(R,normalize(lamp-P))),9.)*beamValue*damp*(.11+1.45*flakes)*(1.-.827*water);
 col+=vec3(.082,.092,.12)*margin*castRain*(.12+.69*fr+.243*flakes);
 col+=vec3(.083,.092,.123)*flakes*castRain*damp*(.23+.52*fr)*(1.-.96*water);
 col+=vec3(.948,.926,.891)*slope6*pow(sat(2.18*fine.g+.209*normalB.b),2.)*castRain*damp*(.129+.89*beamValue);
 col+=damp*(1.-water)*(.017+.061*castRain+.153*fr)*reflected;
 vec3 mirrorDelta=red-P;mirrorDelta.y*=-1.;
 float redSpec=pow(sat(dot(R,normalize(red-P))),mix(12.,108.,water));
 col+=redLight(P,n)*(.43+.94*water)+vec3(.382,.022,.004)*redSpec*exp(-.104*length(mirrorDelta))*(.103+water);
 return washout6(col,V,d,sun,beamValue);
}`,gs=xo+`
varying vec2 vWindShade;
uniform sampler2D sward,aggregate,nAggregate,duff,canopy,thatch,faultAtlas;
${va}
// The highway cut has faces too steep for the top-down meadow UVs.
vec3 bankFace(vec3 face,float beamValue){
    vec2 bank=abs(face.z)>abs(face.x)?P.xy:P.zy;
    vec3 relief0=texture2D(weather,bank*.237).rgb;
    vec2 stratum=vec2(bank.x*.411,bank.y*.913-.091*P.x-.144*P.z)+.132*relief0.g;
    vec3 band=texture2D(weather,stratum).rgb;
    vec2 uv=bank*.483+relief0.rb*.057;
    vec3 grain=texture2D(aggregate,uv).rgb;
    vec2 nr=texture2D(nAggregate,uv).rg;
    float line=abs(fract(stratum.y*2.41+band.b*.18)-.5);
    float split=(1.-smoothstep(.005,.038+.387*fwidth(stratum.y),line))*smoothstep(.375,.642,band.g);
    float growth=smoothstep(.498,.659,relief0.r*.457+band.g*.326+grain.g*.377+.141*max(.0,face.y));
    vec3 grey=mix(vec3(.057,.047,.038),vec3(.245,.224,.196),smoothstep(.094,.497,grain.r+.104*band.g));
    grey=mix(grey,vec3(.157,.156,.071)*(.378+.873*band.b),growth)*(.867-.52*split);
    vec3 N=bumpNormal(face,uv,nr+.157*(band.rg-.5),.956);
    float key=pcfSun(P,face)*day;
    vec3 col=grey*(mix(vec3(.177,.219,.25),vec3(.721,.821,.897),day)+key*.719*sat(dot(N,solar))+.51*flash+.98*beamValue);
    return col;
}
float pathGap(vec2 p,vec2 a,vec2 b){
 vec2 m=b-a;
 return length(p-a-m*sat(dot(p-a,m)/dot(m,m)));
}
vec3 terrain(vec3 V,vec3 normalBase,float d,float sun,float beamValue){
 vec2 g=vec2(-P.z,P.x);
 vec3 macro=texture2D(weather,g*.029).rgb;
 vec3 streak=texture2D(weather,g*.115).rgb;
 vec3 grains=texture2D(weather,g*.91).rgb;
 vec2 rootUV=(vec2(P.x,-P.z)+50.)/vec2(100.,210.);
 float on=1.-smoothstep(.43,.50,max(abs(rootUV.x-.5),abs(rootUV.y-.5)));
 vec3 roots=texture2D(sward,rootUV).rgb;
 roots=mix(vec3(.32,.47,.48),roots,on);
 float verge=roots.y;
 vec2 a=g*.859,b=g*.47+vec2(.256,.042);
 vec2 grid=vec2(dot(g,vec2(.81,.59)),dot(g,vec2(-.59,.81)));
 vec3 soil=texture2D(skin,a).rgb;
 vec3 stone=texture2D(aggregate,grid*.377).rgb;
 vec3 lichen=texture2D(detail,b).rgb;
 float rock=smoothstep(.29,.752,.49*macro.g+.35*streak.b+.21*grains.g)*(.87-verge*.41);
 float deep=roots.x;
 float horizon=smoothstep(3.3,21.,d);
 vec3 base=mix(soil*vec3(1.117,.99,.855),stone*vec3(.85,.825,.803),rock);
 float weed=sat(.23+.63*verge+.21*grains.r-.23*streak.b);
 vec3 dry=vec3(.48,.356,.188)*(.43+lichen.g*1.29+.31*grains.b+.33*macro.r);
 vec2 clumps6=burnAndGrow(P.xz,grains.r);
 dry*=.69+.49*streak.g+.186*macro.g;
 dry*=colourStand(clumps6,.319);
 base*=mix(vec3(1.),colourStand(clumps6,.22),verge*.66);
 base=mix(base,dry,weed*(.21+.59*horizon))*(.83-.087*verge);
 vec2 nr=mix(texture2D(relief,a).xy,texture2D(nAggregate,grid*.377).xy,rock);
 nr+=.23*(texture2D(nDetail,b).xy-.5)*verge;
 // Saturated crushed shale worn through to the foot of the entry.
 float treads=0.;
 float path=99.;
 if(P.x>2.59&&P.x<29.97&&P.z< -31.5&&P.z> -47.13){
  vec2 q=vec2(P.x,-P.z);
  path=min(pathGap(q,vec2(3.78,43.01),vec2(5.31,44.88)),pathGap(q,vec2(5.31,44.88),vec2(6.74,44.18)));
  path=min(path,min(pathGap(q,vec2(14.91,34.31),vec2(15.986,33.876)),pathGap(q,vec2(15.986,33.876),vec2(16.67,39.03))));
  path=min(path,min(pathGap(q,vec2(16.67,39.03),vec2(27.95,39.76)),pathGap(q,vec2(27.95,39.76),vec2(28.07,45.98))));
  path=min(path,pathGap(q,vec2(28.07,45.98),vec2(26.90,45.98)));
 }
 if(P.z< -106.44&&P.z> -109.21&&P.x< -5.7&&P.x> -9.){
    path=length(vec2((P.z+107.7)*1.24,(P.x+7.21)*.683));
 }
 if(path<1.29||abs(P.z+40.)<1.37&&P.x< -3.26&&P.x> -7.0){
   float bend=abs(P.z+40.-.076*sin((P.x+5.)*3.17));
   float scuff=bend+.263*(streak.b-.43)+.347*(grains.g-.51)+.126*(stone.g-.274);
   float footprint=smoothstep(-6.784,-6.085,P.x)*(1.-smoothstep(-4.478,-3.327,P.x));
   treads=(1.-smoothstep(.336,.768,scuff))*footprint;
    treads=max(treads,1.-smoothstep(.297,.844,path+.237*(grains.g-.52)+.29*(stone.g-.388)+.203*(streak.g-.51)));
   vec2 treadUV=grid*.886;
   vec3 chips=texture2D(aggregate,treadUV).rgb;
   vec2 grit=texture2D(nAggregate,treadUV).rg;
   float gritBed=.516+.45*smoothstep(.062,.512,chips.g+.137*(streak.r-.491));
   vec3 trail=mix(soil*vec3(.394,.424,.489),chips*vec3(.677,.642,.596),gritBed);
   float clay=smoothstep(.41,.681,streak.g+.14*(grains.g-.5));
   vec3 pebbles=vec3(.448,.404,.338)*smoothstep(.291,.415,chips.r+.061*grains.b);
   trail+=pebbles*(.198+.352*grains.g);
   base=mix(base,trail*(.733+.265*clay),treads);
   nr=mix(nr,grit+.14*(grains.rb-.5),treads*.908);
 }
 // Rooted tufts in thin as well as thick grass. Give steep banks a
 // slope-correct weave and hide tile repetition in the larger wet patches.
 vec2 mount=vec2(g.x-.119*P.y,g.y+.312*P.y);
 vec2 fibre=mount*.14124+streak.rg*.019+macro.bg*.26;
 vec3 clump=texture2D(thatch,fibre,-.36).rgb;
 // Blend with a vertical projection in steep road cuts. Derivatives are
 // taken in the cross slope, otherwise the pebbles turn into vertical stripes.
 vec2 joints=vec2(1.,0.);
 if(g.x>24.&&g.x<40.&&g.y> -11.&&g.y< -3.)joints=texture2D(faultAtlas,(g+vec2(-24.,11.))/vec2(16.,8.)).rg;
 float cut=max(joints.g,(1.-smoothstep(.456,.821,abs(normalBase.y)))*(1.-treads));
 vec2 fault=vec2(g.x+.135*g.y,P.y-.166*g.y-.064*g.x);
 if(cut>.001){
  vec3 regolith=texture2D(skin,.896*fault).rgb;
  vec3 seal=texture2D(relief,.896*fault).rgb;
  float humus=smoothstep(.24,.634,macro.r*.518+streak.g*.342+.193*grains.g);
  vec3 grit=regolith*mix(vec3(.561,.627,.594),vec3(.994,.926,.914),humus)*(.711+.34*grains.r+.292*streak.r);
  base=mix(base,grit,.941*cut);
  nr=mix(nr,seal.rg,.717*cut);
  clump=mix(clump,texture2D(thatch,.136*fault+macro.rg*.062).rgb,cut);
 }
 float trim=smoothstep(.252,.622,verge*.491+.39*macro.g+.319*streak.r+.218*deep-.118*rock);
 trim*=(1.-.981*treads)*mix(smoothstep(.37,.798,abs(normalBase.y)),.39,cut);
 vec3 rush=mix(vec3(.211,.159,.097),vec3(.68,.531,.324),sat(.146+1.146*clump.b+.23*grains.g));
 float damp=mix(.737,1.,smoothstep(.33,.686,streak.r+.204*clump.b));
 base*=joints.r*damp*(1.-clump.r*(.287+.566*trim)+.062*trim);
 base=mix(base,rush,trim*sat(1.68*clump.g+.184*clump.b));
 nr+=.278*(clump.gb-vec2(.14,.115))*trim;
 vec3 n=bumpNormal(normalBase,g,nr,.97);
 vec3 rill=bumpNormal(normalBase,fault,nr,.714);
 n=normalize(mix(n,rill,.907*cut));
 float casts=1.-roots.z*.78;
 float occlusion=(1.-.59*deep)*(1.-.32*verge);
 float contact=texture2D(canopy,(P.xz+vec2(136.,202.))/vec2(272.,310.)).r;
 float projected=texture2D(canopy,vWindShade).g;
 occlusion*=1.-.68*contact;
 float key=casts*sun*(1.-.886*projected);
 float close=1.-smoothstep(4.6,23.,d);
 if(close>.002){
   vec3 litter=texture2D(duff,grid*.578).rgb;
   if(cut>.001)litter=mix(litter,texture2D(duff,fault*.681).rgb,cut);
   float strength=close*(1.-.51*cut)*(.837+.477*streak.g+.389*deep);
   base*=1.-litter.r*.63*strength;
   vec3 flakes=vec3(.614,.486,.292)*(.45+.39*grains.g+.35*streak.r);
   base=mix(base,flakes,litter.g*strength*.96);
   base+=litter.b*vec3(.284,.266,.239)*strength;
 }
 vec3 light=mix(vec3(.533,.583,.624),vec3(.163,.192,.214),storm)*occlusion;
 light+=vec3(1.24,1.063,.812)*key*sqrt(max(0.,dot(n,solar)));
 light+=flash*.61+beamValue*vec3(1.21,1.12,.98);
 vec3 col=light*base*(.71+.57*macro.r+.12*(streak.g-.5));
 float distanceThatch=smoothstep(12.,39.,d);
 float crestFalloff=smoothstep(19.,63.,d);
 vec3 undercoat=mix(vec3(.138,.087,.049),vec3(.443,.317,.174),smoothstep(.33,.67,.246*macro.r+.84*streak.g+.124*grains.g));
 float bush=mix(.038,.747,smoothstep(.165,.747,verge))*(1.-.81*contact)*(1.-treads);
 undercoat*=colourStand(clumps6,.451);
 col=mix(col,undercoat*(.326+.642*sun+.398*grains.r),.581*distanceThatch*bush*day);
 col+=dry*verge*(.022+.141*horizon)*day*(1.-.84*crestFalloff);
 // Keep late afternoon texture visible after individual stems taper.
 float stubble=trim*(.186+.844*horizon);
 col*=1.+stubble*(.144-.583*clump.r+.684*clump.g+.188*clump.b);
 col+=stubble*clump.g*vec3(.186,.143,.089)*(.095+.771*day+.34*flash);
 
 col+=treads*vec3(.054,.067,.071)*(.347+.62*streak.r)*pow(1.-sat(dot(n,V)),2.11)*day;
 col+=vec3(.045,.041,.038)*key*pow(sat(dot(reflect(-V,n),solar)),43.);
 return washout6(col+redLight(P,n)*.34,V,d,sun,beamValue);
}`;var us=`
void main(){
 vec3 V=normalize(cameraPosition-P);
 float d=length(cameraPosition-P);
 vec3 n=normalize(N);
 if(dot(n,V)<0.)n=-n;
 vec3 k=vec3(.626,.948,.955),o=vec3(1.,.41,.146);
 float skylight=.237+.763*day+.446*flash;
 float emergency=.46+.54*circuit.x;
 float dusk=pow(sat(d*.061),1.36);
 float dirt=field(vec2(P.x+.61*P.z,P.y)*.089);
 vec3 color;
 #ifdef WARD_LIGHT
  color=tint*(.79+.27*dirt+.051*sin(clock*1.91))*(tint.r>tint.g?emergency:skylight);
 #else
  vec3 base=texture2D(skin,U).rgb;
  vec3 grain=texture2D(relief,U).rgb;
  float torch=localBeam(P);
  n=bumpNormal(n,U,grain.xy,.928);
  float rough=clamp(grain.b,.094,.93);
  vec3 R=reflect(-V,n);
  float perp=sat(1.-abs(dot(n,V)));
  vec3 energy=gi();
  float cool=energy.r/.58;
  float warm=energy.g/.57*(.99+.052*sin(clock*3.1));
  float ao=smoothstep(.0,.94,energy.b);
  float cavity=.18+.82*ao;
  float metal=float(WARD_METAL);
  vec3 fill=vec3(.041,.072,.084)*(.26+.74*ao)*(.253+.747*skylight);
  float windowFall=mix(.76,1.01,smoothstep(.03,.44,cool));
  vec3 E=fill+vec3(.429,.791,.799)*sqrt(cool)*1.36*skylight*windowFall+vec3(1.,.408,.15)*sqrt(warm)*.854*emergency;
  vec3 D=normalize(vec3(0.,6.34,-17.1)-P);
  vec3 W=normalize(vec3(-4.55,1.91,-7.53)-P);
  float directional=dot(D,n);
  float reliefLight=clamp(.92+.73*(directional-dot(D,normalize(N))),.53,1.43);
  color=base*(E*reliefLight+torch*vec3(1.21,1.13,1.054));
  vec3 target=P+R*max(0.,(P.z+17.1)/max(.02,-R.z));
  float spec=exp(-.37*sq(target.x)-.55*sq(target.y-6.3))*sat(-R.z*4.);
  float env=pow(sat(dot(R,D)),mix(125.,14.,rough));
  float shine=pow(sat(dot(R,W)),mix(65.,16.,rough));
  float silver=mix(.62,.946,metal);
  float fres=.049+.77*perp*perp*perp;
  float bright=smoothstep(.0,.033,cool);
  float edgeLight=pow(sat(dot(R,normalize(vec3(.08,.84,-1.)))),37.);
  vec3 gloss=k*(.54*spec+.45*env)*(.127+.873*bright)+o*shine*(.11+.57*smoothstep(.002,.05,warm));
  gloss+=k*edgeLight*metal*.57+k*(.064+.17*metal)*fres;
  gloss*=.17+.83*skylight;
  color+=(1.-rough)*cavity*(silver+fres*.43)*gloss;
  if(beam>.5)color+=k*torch*pow(sat(dot(R,normalize(lamp-P))),mix(62.,12.,rough))*.335;
  float spill=exp(-sq((P.z+7.47)*.67)-sq((P.x+4.52)*.53));
  color+=o*spill*(.079+.107*dirt)*emergency*(.86+.14*sin(clock*2.56));
  float poolside=exp(-sq((abs(P.x)-2.2)*4.63)-sq((P.z+8.47)*.227));
  float dapple=texture2D(mist,vec2(P.z*.51+.029*clock,P.y*.36+P.x*.51)).g;
  float edgeWet=poolside*sat(.44+n.y)*(.357+.923*dapple)*(.61+.72*grain.g);
  color+=k*skylight*(.144+.206*metal+.062*perp)*edgeWet;
  // Cool light reflected below the warm shutters, with a broken specular ridge on the wet tiles.
  color+=k*skylight*sat(1.1-abs(n.y))*(.015+.184*env)*(.46+.54*ao)*(.418+.865*grain.g);
  float range=exp(-sq((P.z+8.63)*.167)-sq((P.x+.18)*.31));
  float penetration=pow(sat(dot(normalize(vec3(.0,.451,-1.)),R)),36.);
  color+=skylight*k*(.136+.212*range)*penetration*sat(n.y)*(.232+.795*grain.g);
  color*=(.548+.452*cavity);
  color+=redLight(P,n)*.73;
 #endif
 // Integrate only the part of the camera ray lying in the high window's shaft.
 vec3 ray=-V;
 float div=-ray.z-.965*ray.y;
 float origin=-cameraPosition.z-10.82-.965*cameraPosition.y;
 float i0=(-2.3-origin)/(abs(div)<.0001?.0001:div);
 float i1=(2.3-origin)/(abs(div)<.0001?.0001:div);
 float enter=max(0.,min(i0,i1)),leave=min(d,max(i0,i1));
 float shaft=0.;
 // Exact support of h and across. Rays outside the window shaft cannot
 // contribute any mist. Preserve all five samples inside and at its edges.
 vec2 a=cameraPosition.xy+ray.xy*enter,b=cameraPosition.xy+ray.xy*leave;
 vec2 nearBound=min(a,b),farBound=max(a,b);
 if(leave>enter&&nearBound.x<3.05&&farBound.x> -3.06&&nearBound.y<6.45&&farBound.y> -.47){
   float len=(leave-enter)/5.;
   for(int j=0;j<5;j++){
    vec3 q=cameraPosition+ray*(enter+(float(j)+.5)*len);
    float drop=sat((6.01-q.y)/6.36);
    float drift=-q.z-10.82-q.y*.965;
    float h=smoothstep(-.46,.5,q.y)*(1.-smoothstep(6.01,6.44,q.y));
    float along=1.-smoothstep(.32+.11*drop,1.012+1.491*drop,abs(drift));
    float across=1.-smoothstep(.98-.51*drop,1.08+1.48*drop*drop+.4*drop,abs(q.x+drop*.09));
    vec3 m=texture2D(mist,vec2(q.x-q.z*.27,q.y+q.z*.33)*.23+vec2(clock*.003,-clock*.009)).rgb;
    float vapor=.47+.72*m.r+.23*m.b;
    float bars=.88+.12*cos(q.x*29.)*exp(-drop*4.);
    shaft+=len*along*across*h*vapor*bars*(.073+.443*exp(-drop*4.7));
   }
 }
 color=mix(color,vec3(.05,.176,.179)*(.55+.45*skylight),1.-exp(-d*.021));
 vec3 toglass=vec3(0.,6.32,-17.42)-cameraPosition;
 float coneMask=smoothstep(.0,.32,min(d,length(toglass))/length(toglass));
 float halo=pow(sat(dot(ray,normalize(toglass))),68.)*coneMask;
 color*=mix(vec3(1.),vec3(.887,1.003,.998),skylight*.883);
 color+=k*(1.-exp(-shaft))*.945*skylight;
 color+=vec3(.63,.844,.862)*halo*(.119+.048*dusk)*skylight;
 color+=vec3(.116,.068,.039)*emergency*pow(sat(dot(ray,normalize(vec3(-4.757,2.31,-7.52)-cameraPosition))),71.)*smoothstep(1.5,5.,d);
 // Low wall light under the louvres, attenuated along the view segment.
 color+=emergency*vec3(.129,.076,.034)*slabLight(cameraPosition,P,vec3(-4.728,2.278,-7.44),vec2(.027,.218),vec2(.416,-.062),2.35);
 color+=torchAir(worldPoint(P),worldPoint(cameraPosition))*.77;
 gl_FragColor=vec4(film(color),1.);
}`;var ms=`
  float wave6=1.-step(2.5,piece);
  float ridges=min(abs(band-.19),abs(band-.497));
  float crimp=wave6*(1.-smoothstep(.004,.027,ridges));
  float lip6=wave6*(1.-smoothstep(.002,.016,min(abs(band-.041),abs(band-.654))));
  float edge6=max(cap6,lip6);
  float dent=(1.-smoothstep(.006,.068,abs(band-.342)))*wave6;
  float crevice=lap6*(1.-smoothstep(.002,.025,abs(abs(fract((sheet.x-1.186)/4.134+.5)-.5)*4.134-.124)));
  vec2 coatUV=mat2(.961,-.276,.276,.961)*sheet*.831+piece*vec2(.29,.61);
  vec3 spots=texture2D(detail,coatUV).rgb;
  vec3 spall=texture2D(nDetail,coatUV).rgb;
  vec2 stripUV=vec2(sheet.x*.719,band*.883)+vec2(2.19,.576)*piece;
  vec3 drip=texture2D(weather,stripUV*vec2(1.454,.51)+.03*grain.bg).rgb;
  vec3 runs=texture2D(weather,vec2(5.61*stripUV.x,1.728*stripUV.y)+.019*drip.rg).rgb;
  vec2 tide6=mat2(.821,.571,-.571,.821)*sheet*1.791+vec2(.731,.158)*piece;
  vec3 flake=texture2D(speckMetal,tide6,-.144).rgb;
  vec3 ox=texture2D(nSpeckMetal,tide6,-.144).rgb;
  vec3 pit=texture2D(speckMetal,mat2(.764,-.645,.645,.764)*sheet*4.653+macro.rg*.075).rgb;
  float salt=smoothstep(.142,.291,flake.b+.103*spots.b+.057*(pit.g-.29));
  float crust=smoothstep(.29,.364,pit.r+.036*grain.g);
  float flaked=sat(.887*(1.-salt)+.31*crust);
  float pits6=smoothstep(.005,.095,length(ox.xy-.5));
  float scale6=.51*drip.r+.317*macro.g+.19*grain.r+.113*runs.g+.086*flaked;
  float border6=scale6-.128*(1.-flaked)+.139*dent+.121*crevice+.17*spots.r-.074;
  float rust=smoothstep(.326,.592,border6+.173*flake.r-.043*salt-.046*post6);
  float bloom6=smoothstep(.552,.773,border6+.434*(albedo.r-.339)-.117*salt+.126*pit.r);
  float leach=smoothstep(.341,.621,.31*drip.g+.236*runs.r+.271*macro.r+.146*grain.b+.167*spots.g);
  float score=texture2D(weather,vec2(sheet.x*.632,band*15.78)+drip.rb*.009).b;
  float file6=smoothstep(.412,.719,score)*crimp;
  float abrasion=clamp(.42*file6+.424*crimp*salt+.746*edge6+.138*leach+.124*salt-.073*rust,.0,1.);
  float value6=dot(albedo,vec3(.427,.454,.119));
  vec3 oxide=mix(vec3(.124,.055,.028),vec3(.339,.158,.077),.694*bloom6+.276*leach);
  oxide*=.532+1.264*value6+.378*spots.b;
  vec3 blackSteel=vec3(.105,.096,.091)*(.382+.812*spots.g+.338*macro.g);
  vec3 zinc=vec3(.483,.492,.499)*(.47+.723*spots.g+.334*(drip.g-.45));
  vec3 tint6=mix(blackSteel,oxide,rust*(.918-.422*salt));
  tint6*=.211+.932*flake.r+.471*pit.r+.431*albedo.r+.149*leach;
  tint6*=.878+.229*crust-.289*pits6+.18*salt;
  tint6=mix(tint6,zinc,abrasion*(.061+.427*salt+.172*crust));
  tint6*=1.-.416*dent-.21*crevice-.23*post6;
  albedo=mix(tint6,mix(blackSteel,zinc,.267+.371*leach)*(1.-.35*crust+.189*salt),pin6);
  float rusted=sat(rust*(1.-.723*abrasion)*(.951-.438*salt));
  rough=mix(.246+.181*spall.b,.602+.172*ox.b,rusted);
  rough=mix(rough,.216+.19*runs.r,pin6);
  metal=mix(.849-.712*rusted,.872,pin6);
  vec2 face6=mat2(.821,-.571,.571,.821)*(ox.xy-.5);
  props.xy=.5+(props.xy-.5)*(.669+.337*rust)+.524*(spall.xy-vec2(.455,.548))
                +face6*(.367+.821*flaked)+.029*(runs.rg-.5);
`,hs=`
  // A water film still clings to the exposed folds of the barrier when
  // the sky is clear. It catches softbox-sized highlights at a grazing view.
  float shelf=smoothstep(.18,.936,bump.y);
  float wetEdge=smoothstep(-.15,.25,R.y);
  float level6=sat(.097+.199*salt+.227*crimp+.341*shelf+.273*leach+.43*slick);
  float lustre6=pow(1.-sat(dot(bump,V)),2.17);
  float polished=sat(.59*crimp+.537*file6+pin6*.893+.557*edge6+.136*salt+.117*shelf);
  vec3 topLight=mix(vec3(.691,.749,.794),vec3(.165,.208,.263),storm);
  topLight+=flash*vec3(.817,.87,.926);
  float front6=(.096+.671*lustre6)*(.082+.927*shelf+.294*wetEdge)*(.368+.612*wetEdge);
  float bright6=.136*polished+.286*front6+.577*front6*polished;
  float fleck6=pow(sat(.129+1.441*pit.r+.217*flake.g),2.);
  col+=topLight*vis*level6*bright6*(.147+1.316*fleck6+.221*leach);
  float distanceAA=min(.009,fwidth(band));
  float trace6=(1.-smoothstep(.0012,.0045+distanceAA,min(abs(band-.201),abs(band-.507))))*wave6;
  col+=topLight*trace6*(.074+.243*leach+.181*crust)*(.142+.827*salt+.229*fleck6);
  // The pole-facing finger marks only light up in a narrow cone.
  float lamp6=pow(sat(dot(R,normalize(lamp-P))),39.);
  col+=beamValue*(.19+.529*lamp6)*vec3(.748,.721,.656)*polished*(.147+.763*fleck6)*level6;
`;var vs=`
#ifdef STUCCO
 if(abs(P.x+17.818)<4.673&&abs(P.z+43.)<7.759&&P.y<1.087&&abs(n.y)<.72){
    vec2 a=vec2(P.x-P.z,P.y+1.764);
    vec3 streak=texture2D(weather,a*vec2(1.29,.136)+.014*grain.rb).rgb;
    vec3 sand=texture2D(detail,a*1.161+streak.rg*.086).rgb;
    vec3 pore=texture2D(weather,a*8.728+.081*sand.rb).rgb;
    float f=abs(a.y-.93);
    float strip=1.-smoothstep(.002,.018,f+.054*(pore.r-.5));
    float lime=smoothstep(1.157,1.681,a.y);
    float vent=smoothstep(1.29,1.51,abs(-P.z-41.56))*(1.-smoothstep(1.42,1.528,abs(-P.z-41.56)))*smoothstep(22.,22.42,-P.x);
    float soil=1.-smoothstep(.022,.661,a.y);
    float vein=texture2D(weather,a*vec2(.342,.128)+.065*sand.rg).b;
    float along=.169*streak.g+.21*grain.b+.312*pore.g+.195*sand.r+.153*soil+.092*vent+.144*vein;
    float bloom=smoothstep(.628,.658,along+.036*lime);
    float coal=smoothstep(.666,.757,along);
    float salt=1.-smoothstep(.003,.017,abs(.65-along));
    // Limewashed formwork, patches of base coat and aggregate through
    // the old paint. The bench wall stays dry above the wainscot.
    vec3 plaster=mix(albedo,vec3(.615,.573,.485),.44);
    plaster*=.534+.55*marks+.28*sand.g+.177*pore.r;
    plaster=mix(plaster,vec3(.332,.293,.236)*(.573+.85*sand.r),bloom*.75);
    plaster*=1.-.24*salt-.32*coal-.34*soil-.216*strip;
    plaster+=vec3(.115,.102,.089)*(1.-smoothstep(.054,.139,along))*pore.g;
    albedo=mix(albedo,plaster,.689);
    props.xy=vec2(.5)+(props.xy-.5)*.637+(.035+.126*salt+.18*bloom)*(pore.rg-.5);
    rough=.934-.097*streak.r;
    design*=.842+.15*streak.g+.138*wash;
 }
#endif
#ifdef RECEPTION
 if(P.y< -1.638&&abs(P.x+17.8)<4.736&&abs(P.z+43.)<7.942){
    vec2 pos=vec2(P.x+22.455,-P.z-35.27);
    vec2 coord=pos/.408;
    vec2 g=fract(coord)-.5;
    vec2 edge=.5-abs(g);
    float line=min(edge.x,edge.y);
    float spread=min(.104,.53*fwidth(line));
    float joint=1.-smoothstep(.001-spread,.0075+spread,line);
    float bevel=1.-smoothstep(.009,.029+spread,line);
    float var=fract(52.982*fract(dot(floor(coord),vec2(.06711056,.00583715))));
    float salt=texture2D(weather,pos*7.726+.049*grain.rg).b;
    vec3 stripe=texture2D(weather,pos*vec2(.637,.92)).rgb;
    float specks=smoothstep(.49,.65,.63*salt+.45*grain.g);
    float side=min(min(pos.x,9.334-pos.x),min(pos.y,15.481-pos.y));
    float band=1.-smoothstep(.018,.028,abs(side-.378));
    float scuff=smoothstep(.401,.656,stripe.g*.516+macro.r*.518);
    vec3 ceramic=mix(vec3(.291,.297,.268),vec3(.346,.362,.335),var);
    ceramic*=.413+.266*stripe.g+.449*albedo.g+.293*salt+.243*specks;
    ceramic=mix(ceramic,vec3(.074,.123,.114),(.486+.123*var)*band);
    ceramic*=1.-.393*joint-.174*bevel-.222*scuff-.344*(1.-smoothstep(.012,.27,side));
    albedo=mix(albedo,ceramic,.92);
    props.xy=vec2(.5)+.32*(props.xy-.5)+.014*(stripe.br-.5)+(.023+.053*specks)*(vec2(salt,grain.r)-.5);
    props.xy+=.096*sign(g)*vec2(1.,-1.)*(1.-smoothstep(vec2(.002),vec2(.017),edge));
    rough=.256+.32*scuff+.234*bevel;
    metal=.161;
 }
#endif
`,Bs=`
#ifdef RECEPTION
 if(P.y< -1.692&&abs(P.x+17.8)<4.736&&abs(P.z+43.)<7.942){
   // Area-source highlights on worn floor wax. Closest point on the
   // fluorescent tube, then a short penumbra around the desk window.
   vec3 ray=reflect(-V,normalize(mix(n,bump,.514)));
   vec3 tube=vec3(-15.80,.832,P.z> -43.95?-41.6:-46.1)-P;
   float f=(P.z> -43.95?circuit.y:circuit.x);
   tube.z-=clamp(tube.z-ray.z*tube.y/max(.049,ray.y),-.533,.533);
   float direct=pow(sat(dot(normalize(tube),ray)),mix(451.,32.,rough));
   vec3 hot=vec3(-21.752,-.669,-41.621)-P;
   float lamp=pow(sat(dot(normalize(hot),ray)),mix(238.,43.,rough));
   float litDesk=smoothstep(-21.66,-21.201,P.x);
   float poolOfLight=exp(-sq((P.x+21.27)*1.13)-sq((P.z+41.633)*1.421));
   vec3 on=vec3(.705,.826,.77)*f*direct;
   on+=vec3(1.,.518,.212)*circuit.y*(.976*lamp+.236*poolOfLight)*litDesk;
   vec3 hit=P+ray*max(.0,(P.x+22.54)/max(.021,-ray.x));
   float paneX=abs(abs(hit.z+45.56)-4.);
   float paneLit=(1.-smoothstep(.967,2.243,paneX))*(1.-smoothstep(.44,1.04,abs(hit.y-.079)));
   on+=vec3(.359,.512,.581)*day*paneLit*.511;
   col+=on*(.093+.38*fr)*(.382+.582*ao)*(.863-.507*rough)*(.681+.464*grain.g);
 }
#endif
`,ws=`
  if(kind<1.5)base+=vec3(.025,.024,.022);
  else if(kind<2.5){
     // True fibre length across the boards. Repair scratches retain pale end grain.
     vec3 grain=texture2D(skin,vec2(uv0.y*.546,uv0.x*2.714)+m.r*.013).rgb;
     vec3 pore=texture2D(weather,U*vec2(6.112,.639)+dust.bg*.013).rgb;
     base=mix(base,grain*tint,.419)*(.668+.493*dust.b+.177*pore.g);
     metal=.427;
     if(P.y< -.977&&P.y> -1.099&&P.x< -21.29&&P.z< -40.991&&P.z> -42.392){
        vec2 dist=vec2(.4065,.6965)-abs(P.xz-vec2(-21.7045,-41.6905));
        float edge=1.-smoothstep(.004,.021,min(dist.x,dist.y));
        float worn=smoothstep(.41,.68,dust.g*.443+.533*pore.r+.24*edge);
        base=mix(base,vec3(.34,.205,.099)*(.529+.589*dust.r),.633*worn);
        n=normalize(mix(norm,n,.49));
        metal=.312+.323*(1.-worn);
        vec2 cup=P.xz+vec2(21.468,41.69);
        float ring=1.-smoothstep(.0004,.0035,abs(length(cup+vec2(.024,.038))-.043));
        base*=1.-.321*ring*pore.r;
        float contact=1.-smoothstep(.036,.071,length(cup));
        contact+=1.-smoothstep(.103,.152,length(P.xz+vec2(21.933,41.621)));
        contact+=1.-smoothstep(.002,.035,length(max(vec2(.0),abs(P.xz+vec2(21.744,42.071))-vec2(.21,.168))));
        contact+=1.-smoothstep(.002,.012,length(max(vec2(.0),abs(P.xz+vec2(21.633,41.246))-vec2(.265,.211))));
        base*=1.-.534*min(1.,contact);
     }
  }else if(kind<3.5){
    vec2 grid=U*9.725;
    vec2 cell=fract(grid)-.5;
    float var=fract(52.982*fract(dot(floor(grid),vec2(.06711056,.00583715))));
    vec2 edge=.5-abs(cell);
    float line=min(edge.x,edge.y);
    float width=min(.076,.365*fwidth(line));
    float thin=1.-smoothstep(.002-width,.023+width,line);
    float worn=1.-smoothstep(.016,.052,line+.017*(m.b-.5));
    float shade=1.-smoothstep(.01,.352,P.y+1.641);
    float edgeRot=smoothstep(.465,.594,.614*dust.b+.317*spec.g+.16*worn+.141*shade);
    float run=texture2D(weather,vec2(U.x*1.94,P.y*.194)+.039*m.rg).b;
    base=mix(vec3(.122,.221,.214),vec3(.251,.322,.243),var)*(.635+.296*surface.r+.319*run+.143*dust.r);
    base=mix(base,vec3(.123,.121,.104),.83*thin+.129*edgeRot);
    base*=1.-.42*shade-.162*edgeRot-.208*worn;
    vec2 mask=sign(cell)*(1.-smoothstep(vec2(.003),vec2(.049),edge));
    n=normalize(mix(norm,n,.215)-vec3(mask.x,mask.y,0.)*.169+vec3(cell.x,cell.y,0.)*.027);
    metal=.592-.471*worn;
  }else if(kind<4.5){
    vec3 pores=texture2D(weather,U*11.14+dust.rg*.127).rgb;
    float ox=smoothstep(.574,.668,.36*m.r+.32*dust.g+.136*spec.r+.269*pores.g);
    base=mix(base,vec3(.249,.097,.031)*(.521+.679*pores.b),ox);
    base*=.853+.271*dust.b;
    metal=.716-.341*ox;
    n=normalize(mix(norm,n,.559+.338*ox));
  }else if(kind<5.5){
    vec3 hole=texture2D(weather,U*8.145+dust.rg*.019).rgb;
    float patina=.488*hole.r+.31*dust.g+.329*m.g;
    base=mix(base,vec3(.227,.157,.094),.34);
    base=mix(base,vec3(.072,.106,.075),smoothstep(.615,.723,patina)*.73);
    metal=.934-.22*smoothstep(.475,.673,patina);
    n=normalize(mix(norm,n,.438+patina*.514));
  }else if(kind<6.5)base=tint*(.47+.213*surface.r+.053*dust.r);
  else if(kind<7.5){
    vec3 fibres=texture2D(weather,U*16.281+.038*m.rg).rgb;
    float dots=texture2D(weather,U*49.38+dust.rg*.054).g;
    float tone=.446*fibres.r+.261*surface.g+.383*dots+.093*dust.g;
    base=mix(vec3(.125,.066,.034),vec3(.49,.314,.161),smoothstep(.263,.673,tone));
    base*=.649+.41*fibres.g+.317*dots;
    n=normalize(mix(norm,n,.41)+(fibres-.5)*.157);
    metal=.054;
  }else if(kind<8.5){
    base=surface*(.852+.264*m.r);n=norm;metal=.061;
    if(kind<8.11&&uv0.y>.502&&uv0.x>.375&&uv0.x<.5){
       // The second hand ticks on whole seconds. Its stem and case remain fixed
       // to the dial when the player leans or the power goes down.
       vec2 v=(uv0-vec2(.4375,.748))*vec2(16.26,-4.067);
       float t=clock-max(.0,seconds5-5.132);
       float phase=floor(t)+smoothstep(.91,.995,fract(t));
       float tick=phase*.104719755;
       vec2 a=vec2(sin(tick),cos(tick));
       float w=max(.003,.5*fwidth(v.x)+.5*fwidth(v.y));
       float stem=length(v-a*clamp(dot(v,a),-.175,.837));
       base=mix(base,vec3(.438,.071,.027),1.-smoothstep(.008-w,.009+w,stem));
       base*=1.286-.391*smoothstep(.822,1.,length(v));
    }
  }
`,xs=`
 if(abs(P.x+21.862)<2.311&&abs(P.z+41.621)<2.228&&P.y<.16){
     vec3 L=vec3(-21.752,-.661,-41.621)-P;
     float r=dot(L,L);
     float near=1./(1.+r*4.154);
     float burst=pow(sat(dot(normalize(L),R)),17.+74.*metal);
     float w=circuit.y*near*burst*metal;
     color+=vec3(1.,.571,.25)*w*.874;
     if(P.y> -1.095&&P.y< -1.002&&abs(P.x+21.704)<.408&&abs(P.z+41.69)<.698){
        vec2 delta=abs(P.xz+vec2(21.7045,41.6905));
        float edge=1.-smoothstep(.0,.017,min(.4065-delta.x,.6965-delta.y));
        color+=vec3(.166,.084,.042)*circuit.y*edge*sat(.55+dot(n,V));
     }
 }
`;import*as Ba from"./lib/three.module.min.js";function bs(){let e=document.createElement("canvas");e.width=2048,e.height=1024;let t=e.getContext("2d",{alpha:!1}),o=59143,a=()=>(o=Math.imul(o,1664525)+1013904223>>>0)/4294967296;function l(s,x){t.setTransform(1,0,0,1,s%4*512,Math.floor(s/4)*512),t.fillStyle=x,t.fillRect(0,0,512,512)}function r(s,x,g,v,w,d,h="Arial",A=600){t.fillStyle=w,t.font=A+" "+v+"px "+h,t.fillText(s,x,g,d)}function i(s,x,g,v,w){t.fillStyle=w,t.fillRect(s,x,g,v)}let m="#183b36",B="#252928",n="#ddcfac",f="#8c3323";l(0,m),i(0,20,511,7,n),i(0,481,511,7,n),r("N O R T H   F O R K      /      D U T Y     R O S T E R",16,365,234,n,480);for(let s of[1,2,6]){l(s,s===2?"#cfcfbb":s===6?"#cabca4":"#dacba9"),r("NF  /  04",27,42,24,m,103),r("HYDROTHERAPY    \u2022    OPERATIONS",180,39,15,B,300),i(24,54,466,4,m),r(s===1?"PUMP   LOG":s===2?"NIGHT   SHIFT":"TRANSFER",24,93,35,B,307,"Georgia"),r(s===1?"6  /  16":"UNIT  03",368,91,19,f,117),i(24,117,466,20,m),r(s===2?"HOUR              OPERATOR                 WARD                  CHECK":"TIME           INTAKE                     PRESSURE                   INITIALS",33,132,13,n,443);for(let x of[24,112,252,381,489])i(x,137,1,311,"#756d59");for(let x=0;x<14;x++){let g=137+x*24;if(i(24,g,466,1,"#756d59"),!(x>=(s===6?4:s===1?10:12))){r(String((18+x)%24).padStart(2,"0")+" 00",33,g+17,14,B,76,"Courier New"),r(s===2?["T. LANE","R. HALE","M. WELLS"][x%3]:x<8?"OPEN":"SHUT",124,g+17,16,B,116,"Courier New",500),r(s===1?String(72+x*11%21)+" psi":x===7?"NO ENTRY":"B  /  02",264,g+17,15,x===7?f:B,105,"Courier New",600),t.beginPath(),t.strokeStyle=x===7?f:B,t.lineWidth=1.4,t.moveTo(402,g+16);for(let v=0;v<13;v++)t.lineTo(404+v*4+a()*9,g+20-a()*17);t.stroke()}}r("RETURN TO THE DUTY OFFICE BEFORE 07 00",26,481,12,m,362,"Courier New"),r("NF\u2014"+(s+12),415,482,15,f,66)}l(3,"#c7bea1"),r("B  /  WATER   SERVICE",23,61,37,B,456),i(25,77,456,3,B),t.lineWidth=4,t.strokeStyle=m;for(let[s,x,g,v]of[[42,130,125,226],[167,214,114,44],[281,119,168,207],[304,137,74,66],[281,326,64,93]])t.strokeRect(s,x,g,v);for(let s=0;s<13;s++)i(58,146+s*15,92,4,"#776b51");r("01",77,401,26,B,98),r("02",311,257,26,B,66),r("03",385,388,37,f,96),t.strokeStyle=f,t.lineWidth=7,t.beginPath(),t.arc(398,375,48,0,Math.PI*2),t.stroke(),r("WEST  BANK     /     SERVICE  GALLERY",25,485,18,m,437),l(4,f),t.scale(.5,1),r("STAFF ONLY",19,385,318,n,469),l(5,"#d5c7a1"),t.scale(.5,1),r("03",67,349,316,f,380,"Georgia"),t.setTransform(.5,0,0,1,896,768);let c=t.createRadialGradient(12,-21,52,0,0,255);c.addColorStop(0,"#ece3cd"),c.addColorStop(.77,"#dfd4ba"),c.addColorStop(.925,"#cabea4"),c.addColorStop(1,"#917658"),i(-256,-256,512,512,c),t.save(),t.textAlign="center",t.textBaseline="middle";for(let s=0;s<60;s++)t.save(),t.rotate(s*Math.PI/30),i(s%5?-1.45:-3,-231,s%5?2.9:6,s%5?9:20,B),t.restore(),s%5===0&&r(String(s===0?12:s/5),181*Math.sin(s*Math.PI/30),-181*Math.cos(s*Math.PI/30)+2,47,"#0e1718",92,"Arial",700);r("N O R T H    F O R K",0,-94,17,m,129,"Georgia"),r("ELECTRIC",0,-77,11,B,110),r("1 2 0   V     /     6 0   C Y C L E S",0,101,9,f,166),t.restore();for(let s=0;s<6;s++){let x=a()*411-205,g=Math.sqrt(57600-x*x)*(s%2?1:-1);t.beginPath(),t.moveTo(x,g);for(let v=0;v<9;v++)x+=a()*24-12,g+=(s%2?-1:1)*(2+a()*8),t.lineTo(x,g);t.strokeStyle="rgba(88,54,33,.27)",t.lineWidth=.87,t.stroke()}t.setTransform(.5,0,0,1,256,512),i(0,0,512,512,m),i(11,14,490,485,n),i(16,20,480,472,m),r("NORTH  FORK",44,86,53,n,416),r("B  04",53,358,283,n,418,"Georgia"),i(29,390,453,5,n),r("RECOVERY  WARD",36,465,59,n,435),l(7,"#ded1af"),i(12,18,488,474,m),i(18,29,476,452,"#ded1af"),r("NORTH  FORK",34,126,86,m,339),r("INTAKE",28,346,214,m,319),r("B",364,345,301,f,113),r("HYDROTHERAPY   /   WEST  WARD",35,442,47,B,431),t.resetTransform();for(let s=0;s<64e3;s++)t.fillStyle=s%3?"rgba(32,20,9,.149)":"rgba(253,211,146,.12)",t.fillRect(a()*2048,a()*1024,a()*2.6,a()*3.2);let p=new Ba.CanvasTexture(e);return p.flipY=!1,p.anisotropy=4,p}var As={Darken:["paint",1,.452,[.186,.182,.159]],Walnut:["wood",2,1.204,[.696,.482,.334]],Skirt:["slab",3,.958,[.454,.672,.61]],Sage:["paint",4,.827,[.326,.558,.483]],Bronze:["rust",5,.732,[.82,.633,.417]],Paper:["slab",6,.249,[1,.946,.793]],Pinboard:["bark",7,1.318,[.913,.617,.371]],Print:["paperwork",8,1],Amber:["slab",9,.947],Frosted:["slab",10,.562],Porcelain:["slab",11,.684],AmberGlass:["rust",12,.17],Cot:["slab",15,.57],Path:["slab",13,1.07],Index:["dispatch",8.327,1]},wa=`
float dutyFall(vec3 p,vec3 n,vec3 target,float len){
 vec3 v=target-p;
 v.x-=clamp(v.x,-len,len);
 float d=dot(v,v);
 return (.16+.84*max(0.,dot(n,normalize(v))))/(1.+d*.77);
}
vec3 treatmentLights(vec3 p,vec3 n,vec3 view){
 vec3 result=vec3(0.);
 // Bounced light along the two remote corridors remains local to each
 // building. Its warm lamp contacts share their own circuit with the bulbs.
 if(p.x>16.39&&p.x<28.89&&p.z< -40.71&&p.z> -57.52&&p.y< -7.95){
    float sign=dutyFall(p,n,vec3(27.181,-8.872,-47.794),.041);
    float internal=smoothstep(16.891,17.515,p.x)*(1.-smoothstep(26.572,27.04,p.x));
    float north=smoothstep(49.72,50.16,-p.z);
    vec3 tube=p.x<21.?vec3(18.967,-8.419,-46.003):vec3(23.21,-8.419,-47.371);
    float cold=dutyFall(p,n,mix(tube,vec3(21.86,-8.419,-53.43),north),.63);
    float bounce=smoothstep(.15,3.31,abs(p.x-22.))*.21;
    float feed=mix(circuit.x,circuit.y,north);
    result=internal*(vec3(.49,.721,.682)*(.099+bounce*day+1.02*feed*cold)+vec3(.041,.047,.051)*day)
          +vec3(1.,.477,.159)*(.083+.914*circuit.y)*sign*(1.-internal);
 }
 else if(p.x< -11.1&&p.x> -20.26&&p.z< -108.9&&p.z> -119.18&&p.y> -4.96&&p.y<1.){
    float sign=dutyFall(p,n,vec3(-13.024,-.33,-116.049),.05);
    float led=dutyFall(p,n,vec3(-19.28,-1.126,-114.),.05);
    float tube=dutyFall(p,n,vec3(-16.407,.378,-114.),.61);
    float indoor=(1.-smoothstep(-13.71,-13.41,p.x))*step(112.118,-p.z)*step(-p.z,115.872);
    result=vec3(1.,.473,.184)*((.327+.821*circuit.y)*sign*(1.-indoor)+.516*led)+
      indoor*vec3(.549,.728,.67)*(.11+.17*day+(.156+.916*circuit.x)*tube);
 }
 else if(abs(p.x+17.8)<=6.9&&abs(p.z+43.)<=8.59&&p.y<=1.38&&p.y>= -2.75){
 float outside=smoothstep(-13.606,-12.97,p.x);
 float south=1.-smoothstep(43.8,44.14,-p.z);
 float ca=mix(circuit.x,circuit.y,south);
 float on=circuit.y;
 vec3 overhead=vec3(-15.8,.832,south>.5?-41.6:-46.1);
 vec3 night=vec3(-21.752,-.662,-41.621);
 vec3 signboard=vec3(-12.526,.612,-40.);
 float f=dutyFall(p.zyx,n.zyx,overhead.zyx,.536);
 float amber=dutyFall(p,n,night,.048)*south;
 float cone=smoothstep(.267,.878,dot(normalize(p-night),vec3(.38,-.924,0.)));
 amber*=.284+.953*cone+.082*(1.-smoothstep(.193,1.181,distance(p,night)));
 float s=dutyFall(p,n,signboard,.0);
 float inside=1.-outside;
 float spill=exp(-abs(p.x+22.312)*.518);
 vec3 strip=vec3(.696,.811,.767)*ca;
 vec3 tungsten=vec3(1.,.575,.264);
 vec3 windowLight=vec3(.193,.229,.271)*(.158+.842*day)*spill*(.51+.499*abs(n.x));
 vec3 local=strip*(.129+.863*f)+windowLight+vec3(.011,.018,.027);
 local+=tungsten*(.151*amber+on*1.66*amber);
 result=local*inside+tungsten*(.083+.681*on)*s*(.16+.84*outside);
 }
 return result;
}
`,ys=po+`
 uniform vec2 circuit;
 ${wa}
 void main(){
   vec3 norm=normalize(N);vec3 V=normalize(cameraPosition-P);
   if(dot(norm,V)<0.)norm=-norm;
   float d=length(P-cameraPosition);
   vec2 uv0=U/repeatScale;
   vec3 m=texture2D(weather,vec2(P.x*.29+P.z*.137,P.y*.94+P.z*.59)).rgb;
   if(kind>12.5){
     vec3 G=abs(norm);
     uv0=(G.y>max(G.x,G.z)?P.xz:G.x>G.z?P.zy:P.xy)*1.127;
     m=texture2D(weather,uv0*.732).rgb;
   }
   vec3 dust=texture2D(weather,uv0*2.3).rgb;
   if(kind>7.5&&kind<8.11&&!(uv0.x>.375&&uv0.x<.5&&uv0.y>.5))uv0.y=2.*uv0.y-.502*step(.5,uv0.y);
   vec3 surface=texture2D(skin,uv0).rgb;
   vec3 spec=texture2D(relief,uv0).rgb;
   vec3 base=tint*surface;
   float wear=.832+.374*dust.g;
   vec3 n=bumpNormal(norm,uv0,spec.xy,.655);
   float metal=.219;
   ${ws}
   else if(kind<10.5){
      float state=kind<9.5?circuit.y:mix(circuit.x,circuit.y,step(-44.,P.z));
      if(P.z< -104.)state=kind<9.5?.327+.673*circuit.y:.156+.844*circuit.x;
      else if(P.x>16.35&&kind>9.5)state=mix(circuit.x,circuit.y,step(50.,-P.z));
      vec3 bulb=kind<9.5?vec3(1.24,.814,.417):vec3(.896,1.03,.967);
      float glow=.084+1.21*state;
      if(kind<9.5&&P.x>6.6&&P.x<15.8&&P.z< -33.1)glow*=.197;
      gl_FragColor=vec4(weatherVeil(bulb*glow*(.93+.139*m.g),P,d,lightning),1.);return;
   }else if(kind<11.5){base=vec3(.757,.71,.56)*(.74+.383*dust.r);metal=.446;}
   else if(kind<12.5){base=vec3(.163,.079,.016);metal=.798;}
   else if(kind>14.5){
      // The UVs are in metres on the fabric, so the weave follows the
      // rotation of a loose blanket or pillow, including the boxed edges.
      float bolster=step(1.,U.x)*(1.-step(3.,U.x)),fold=step(3.,U.x);
      vec2 cloth=U-vec2(fold*4.+bolster*2.+.5,.5);
      vec2 seam=abs(cloth)-mix(mix(vec2(.373,.824),vec2(.289,.188),bolster),vec2(.361,.359),fold);
      vec2 warp=cloth+.001*vec2(sin(cloth.x*141.),sin(cloth.y*73.));
      vec2 f=warp*vec2(174.,209.);
      vec2 fade=1.-smoothstep(.091,.585,fwidth(f));
      vec2 twill=cos(f*6.2831853)*fade;
      vec3 stains=texture2D(weather,cloth*.819+P.xz*.63).rgb;
      vec3 thread=texture2D(weather,cloth*7.31).rgb;
      float r=fract(warp.x*23.6);
      float stripe=1.-smoothstep(.041,.137+fwidth(r),abs(.5-r));
      float selvage=1.-smoothstep(.0018,.004+fwidth(warp.y),abs(.306-abs(warp.y)));
      float border=abs(max(seam.x,seam.y)+.016);
      float stitch=1.-smoothstep(.00021,.0024+fwidth(border),border);
      float decay=smoothstep(.534,.641,.374*thread.g+.384*stains.r+.211*dust.r+.136*stains.b);
      vec3 ticks=vec3(.388,.379,.286)*(1.-vec3(.45,.267,.13)*stripe);
      vec3 drill=vec3(.534,.511,.429)*(1.-stripe*.069);
      vec3 wool=mix(vec3(.083,.141,.117),vec3(.167,.111,.079),step(19.,P.x))*(1.+.575*selvage);
      base=mix(mix(ticks,drill,bolster),wool,fold);
      base=mix(base,vec3(.161,.092,.044),.47*decay);
      base*=(.676+.451*thread.r+.218*stains.r)*(.941+.064*(twill.x+twill.y)-.418*stitch);
      n=normalize(mix(norm,n,.263)+vec3(twill.x,0.,twill.y)*.105+.25*(thread-.5));
      metal=.031;
   }
   else{
      float batch=fract(sin(floor((P.x+12.0155)/.393)*.7831+2.75)*26.335);
      vec2 faceUV=uv0*vec2(.719,.451)+vec2(.19*batch,.317*batch);
      vec3 cement=texture2D(skin,faceUV).rgb;
      vec3 salt=texture2D(weather,faceUV*vec2(2.17,.937)).rgb;
      vec3 spot=texture2D(weather,faceUV*vec2(6.38,4.481)).rgb;
      float crust=smoothstep(.521,.626,.317*salt.g+.288*dust.g+.371*spot.r+.137*cement.r);
      base=mix(base,cement,.614);
      base*=vec3(.639,.624,.592)*(.668+.457*m.b+.18*batch-.177*crust);
      n=normalize(n+(spot-.5)*.309*(.55+crust));
      base+=vec3(.042,.041,.034)*smoothstep(.599,.747,.476*spot.g+.49*dust.r);
      float seam=abs(fract((P.x+11.819)/.393)-.5);
      base*=.916+.136*smoothstep(.0,.072,seam);
      if(P.z< -100.||P.x>3.2){
         vec2 joints=vec2((P.x+P.z)*.762,P.y*.927);
         vec2 grid=abs(fract(joints+.5)-.5);
         float grime=smoothstep(.36,.68,.62*salt.g+.387*spot.r+.187*(1.-cement.r));
         float side=1.-smoothstep(.28,.86,abs(norm.y));
         float run=texture2D(weather,vec2(joints.x*2.11,P.y*.118)+.137*spot.r).r;
         float wire=1.-smoothstep(.001,.009,min(grid.x,grid.y));
         float dimples=1.-smoothstep(.002,.017,length(grid-vec2(.113,.129)));
         base*=1.-side*(.27*wire+.39*dimples+.292*grime+.19*run);
         base+=vec3(.092,.082,.068)*smoothstep(.37,.774,dust.g)*side;
      }
      base*=.848+.121*smoothstep(.12,.647,n.y);
      float moss=smoothstep(.514,.701,.414*m.g+.453*dust.g+.184*surface.g+.09*smoothstep(.46,.71,abs(P.z+40.)));
      base=mix(base,vec3(.141,.156,.078),moss*.616);
      metal=.471;
   }
   float pearls6=.0;
   vec4 coat6=rainCoat(P,norm,n,uv0*min(1.76,repeatScale),.742-.527*metal,rainOpen(P+norm*.083),d,pearls6);
   base*=1.-coat6.w*(.376-.16*metal);
   n=coat6.xyz;
   vec3 L=gi();
   float power=mix(circuit.x,circuit.y,step(-44.,P.z));
   float a=sqrt(sat(L.x)),b=sqrt(sat(L.y));
   vec3 daySky=mix(vec3(.14,.181,.217),vec3(.658,.744,.843),day);
   vec3 light=daySky*(.061+.953*a)+flash*.418;
   light+=treatmentLights(P,n,V);
   light+=vec3(.46,.472,.368)*power*b;
   light+=vec3(1.118,1.022,.834)*max(dot(n,solar),0.)*pcfSun(P,n)*day;
   light+=vec3(1.19,1.147,1.046)*localBeam(P);
   if(P.x>7.18&&P.x<15.27&&P.z< -33.24&&P.z> -43.4&&P.y< -5.35){
     vec2 rel=vec2(P.x-7.38,-P.z-43.41);
     vec2 stepDir=vec2(.213,-.257);
     float l=dot(rel,stepDir)/dot(stepDir,stepDir);
     float j=l<7.5?4.:l<13.5?11.:l<19.5?16.:l<26.5?23.:30.;
     vec3 lampPos=vec3(7.38+.213*j-.413,-5.231-.188*(min(16.,j)+max(0.,j-19.)),-43.41+.257*j+.454);
     vec3 ds=lampPos-P;
     float g=smoothstep(-.1,.08,ds.y)*max(.0,dot(n,normalize(ds)));
     light+=circuit.y*vec3(.759,.372,.081)*g*exp(-6.17*dot(ds.xz,ds.xz))/(.78+dot(ds,ds));
   }
   if(kind>7.5&&kind<8.11&&uv0.y>.502&&uv0.x>.375&&uv0.x<.5)light+=vec3(.22,.212,.165)*(.06+.497*day+.528*circuit.y);
   vec3 color=base*wear*light*(.32+.68*L.z);
   float fresnel=pow(1.-max(0.,dot(n,V)),3.);
   color+=metal*(.032+.184*fresnel)*light;
   vec3 R=reflect(-V,n);
   ${xs}
   vec3 tube=vec3(-15.8,.832,P.z>-44.?-41.6:-46.1);
   if(P.z< -104.){tube=vec3(-16.407,.378,-114.);power=.156+.844*circuit.x;}
   else if(P.x>16.2){tube=P.z< -50.?vec3(21.86,-8.419,-53.43):P.x<21.?vec3(18.967,-8.419,-46.003):vec3(23.21,-8.419,-47.371);
      power=mix(circuit.x,circuit.y,step(50.,-P.z));}
   color+=vec3(.493,.589,.527)*power*metal*pow(sat(dot(normalize(tube-P),R)),51.);
   if(coat6.w>.001)color+=clearWater(P,n,V,coat6.w,pearls6,.21,day*a,localBeam(P),.12+.88*a);
   vec3 roomHaze=facilityAir(cameraPosition,P,circuit)+torchAir(P,cameraPosition);
   gl_FragColor=vec4(film(weatherVeil(color,P,d,lightning)+roomHaze),1.);
 }
`;function Qs(){let e=document.createElement("canvas");e.width=1536,e.height=768;let t=e.getContext("2d",{alpha:!1}),o="#153530",a="#ded5b9",l="#89321f",r="#2c2924";t.scale(.75,.75),t.fillStyle=o,t.fillRect(0,0,2048,1024);function i(f,c,p,s,x){t.fillStyle=x,t.fillRect(f,c,p,s)}function m(f,c,p,s,x,g=442,v="Arial",w=700){t.font=w+" "+s+"px "+v,t.fillStyle=x,t.fillText(f,c,p,g)}function B(f,c,p){t.setTransform(.75,0,0,.75,f%4*384,(f>>2)*384),i(0,0,512,512,p),i(12,13,488,486,c),i(18,21,476,470,p),m("N O R T H    F O R K",32,78,54,c,426),i(32,99,448,4,c);for(let s of[31,481])for(let x of[32,480])t.fillStyle=c,t.beginPath(),t.arc(s,x,6,0,Math.PI*2),t.fill(),i(s-5,x-1,10,2,p)}B(0,o,a),m("EAST",33,307,204,o,301),m("C",361,306,213,l,101),i(31,338,449,4,o),m("DAY   WARD    /    INTAKE",32,432,71,o,443),B(1,a,o),m("C    03",29,314,249,a,451,"Georgia"),m("OBSERVATION",34,441,69,a,438),B(2,r,a),m("RELAY   /   WEATHER  LOG",27,142,28,r),i(28,161,454,282,"#c6bda3");for(let f=0;f<28;f++)i(31+f*16,161,1,282,"#9f8f7e");for(let f=0;f<17;f++)i(28,164+f*17,454,1,"#9f8f7e");for(let f=0;f<3;f++){t.strokeStyle=f===2?l:o,t.lineWidth=2,t.beginPath();for(let c=0;c<451;c++){let p=c>281?6+34*Math.exp(-Math.pow((c-348)*.019,2)):5;t.lineTo(30+c,204+f*92+p*(Math.sin(c*2.8+f)*.53+Math.cos(c*(f+.268))*.23+Math.sin(c*.315)*.49))}t.stroke()}m("NF\u201474         02 16       SIGNAL  LOST",35,471,18,l,418,"Consolas"),B(3,r,a),m("RADIO  /  RELAY PLAN",34,144,30,o),t.lineWidth=3;for(let f=0;f<3;f++){let c=51+145*f;i(c,224,103,4,o);for(let p=-1;p<2;p++)t.beginPath(),t.moveTo(c+47+p*47,224),t.lineTo(c+51,184),t.lineTo(c+88,296),t.stroke();i(c+9,299,77,41,r),m("0"+(f+1),c+32,327,23,a),f<2&&i(c+88,321,64,2,r)}m("INSPECT     THE     WEST     LINE",33,411,26,l),m("ENCLOSURE   CHECK      NF\u2014043",33,469,17,o),B(4,a,o),m("RELAY",27,307,233,a,459),i(35,352,442,4,a),m("03   /   EAST    RIDGE",36,452,62,a),t.resetTransform();for(let f=0;f<24281;f++){let c=(f+17)*13.537;i(768+Math.sin(c*11.7)*768,384+Math.cos(c*37.14)*384,1+f%3,2,f%3?"#24190725":"#eddba123")}let n=new Ba.CanvasTexture(e);return n.flipY=!1,n.anisotropy=8,n}var Cs=`
#if defined(GIRDERS) || defined(RAIL)
uniform sampler2D speckMetal,nSpeckMetal;
#endif
#ifndef PAVEMENT
uniform vec2 circuit;
#endif
#ifdef SOIL
uniform float mirrorPass;
#endif
#ifdef WING
${wa}
#endif
vec3 worldMist(vec3 c,float d){return weatherVeil(c,P,d,lightning);}
#if !defined(PAVEMENT) && !defined(SOIL)
vec2 planes(vec3 point,vec3 n){
 n=abs(n);
 if(n.y>max(n.x,n.z))return point.xz;
 return n.x>n.z?vec2(-point.z,point.y):point.xy;
}
vec3 material(vec3 V,vec3 n,float d,float lit,float beamValue){
 vec3 color=tint;
 vec3 light=gi();
 float ao=light.z;
 float metal=0.,pane=0.;
 vec2 st=planes(P,n)/repeatScale;
 #ifdef PERP
 vec3 a=normalize(cross(dFdx(P),dFdy(P)));
 st=planes(P,a)/repeatScale;
 #endif
 #ifdef BODY
 st=U/repeatScale;
 #endif
 #if defined(GIRDERS) || defined(RAIL)
 float piece=floor(U.y);
 float band=U.y-piece;
 // Longitudinal and unfolded cross-section coordinates are in metres. They
 // survive the bends, ripped ends and the full six degree-of-freedom flight.
 vec2 sheet=vec2(U.x,band);
 float cap6=step(4.5,piece),pin6=1.-step(.5,abs(piece-4.)),post6=1.-step(.5,abs(piece-3.));
 float lap6=1.-step(.5,abs(piece-2.));
 st=sheet*vec2(1.2346,1.25)+piece*vec2(.311,.236);
 #ifdef RAILLIGHT
 vec3 warped=normalize(cross(dFdx(P),dFdy(P)));
 n=normalize(mix(n,warped,.778*smoothstep(.217,.827,buckling)));
 #endif
 #endif
 #ifdef POWERLINE
 #ifdef TIMBER_POLE
 // Bark follows the original trunk even where it breaks loose.
 st=U;
 #else
 st=planes(origin,normalize(cross(dFdx(origin),dFdy(origin))))*.852;
 #endif
 #endif
 #ifdef CABLE
 return vec3(.042,.045,.043)*(.68+.36*day+.4*flash);
 #endif
 #ifdef FLEET
 vec3 plane=style<.5?vec3(.731,.733,.705):style<1.5?vec3(.44,.067,.053):style<2.5?vec3(.153,.17,.19):style<3.5?vec3(.083,.12,.15):vec3(.314,.319,.347);
 if(style>4.5)return (style<5.5?vec3(1.,.054,.008):vec3(.19,1.,.348))*(.54+1.29*pow(max(0.,sin(clock*5.27)),6.));
 float a=.38+.29*n.y;
 return plane*(a+lit*vec3(1.,.924,.79)*sat(dot(n,solar))+.29*flash)*(1.-storm*.701);
 #endif
 #ifdef ROCK
 st=planes(origin,normalize(cross(dFdx(origin),dFdy(origin))))*1.584;
 color=mix(vec3(.538,.512,.493),vec3(.906,.883,.827),fract(style*.382+.616));st+=vec2(style*.47,style*.216);
 if(style>249.5)st=U;
 ao=.688;
 #endif
 #ifdef SALVIA
 st=planes(origin,normalize(cross(dFdx(origin),dFdy(origin))))*.647;
 if(style<.5)color=vec3(.891,.87,.835);
 else if(style<1.5)color=vec3(.51,.341,.218);
 else if(style<2.5)color=vec3(.36,.316,.211);
 else if(style<3.5)color=vec3(.34,.424,.373);
 else if(style<4.5){color=vec3(.22,.203,.194);metal=.8;}
 else if(style<5.5)color=vec3(1.082,1.043,.923);
 else if(style<6.5)color=vec3(.71,.61,.467);
 else if(style<7.5){color=vec3(.472,.436,.403);metal=.74;}
 else if(style<8.5)color=vec3(.586,.446,.325);
 else if(style<9.5){color=vec3(.351,.347,.34);metal=.71;}
 else if(style<11.5)pane=1.;
 else if(style<12.5)color=vec3(.613,.58,.523);
 else if(style<13.5){color=vec3(.263,.176,.129);metal=.84;}
 else color=vec3(.166,.15,.135);
 ao=.873;
 #endif
 #ifdef TINTED
 pane=1.;
 #endif
 #ifdef FOREST
 st=vec2(dot(P.xz,vec2(.93,.36)),P.y)*.69;
 if(U.x>.5){
  float v=texture2D(weather,P.xz*.637).g;
  float hue=fract(P.y*.24+v*.41);
  vec3 pine=mix(vec3(.056,.077,.051),vec3(.124,.171,.101),v);
  return pine*(.626+.27*hue+lit*.713*max(.0,dot(n,solar)))*(1.-.8*storm)+.037*flash;
 }
 #endif
 vec3 albedo=texture2D(skin,st).rgb;
 vec3 props=texture2D(relief,st).rgb;
 vec3 macro=texture2D(weather,st*.149+vec2(.17,.68)).rgb;
 vec3 grain=texture2D(weather,st*1.65).rgb;
 float rough=props.b;
 #ifdef ROCK
 float mineral=dot(albedo,vec3(.24,.596,.164));
 albedo=mix(vec3(.136,.129,.112),vec3(.423,.429,.447),smoothstep(.072,.469,mineral+grain.g*.138));
 albedo*=.671+.59*grain.r;
 if(style>249.5){
   vec3 slab=texture2D(detail,U).rgb;
   vec3 grainN=texture2D(nDetail,U).rgb;
   float dirt=texture2D(weather,U*19.7).r;
   vec3 fissures=texture2D(skin,U*8.64).rgb;
   float quartz=dot(slab,vec3(.234,.673,.093));
   slab=mix(slab,vec3(.974,.979,.998)*quartz,.69);
   albedo=slab*(.773+.439*fissures.r+.293*dirt);
   albedo*=.804+.454*smoothstep(.114,.563,quartz);
   props.xy=grainN.xy+(props.xy-.5)*.117;
   rough=.345+.53*grainN.b;
   grain=texture2D(weather,U*10.375).rgb;
   ao=.294+.502*smoothstep(-.006,.091+.201*settled.y,settled.x);
   color*=mix(vec3(.821,.762,.716),vec3(.789,.847,.902),fract(.418*style));
 }
 #endif
 float design=1.;
 #ifdef CHIPS
 // Fragments retain a stained glaze on the face, a clean lip and an exposed
 // bisque core on the fracture. The batch id stays the same across chips.
 if(U.x< -31.9){
   float batch=-U.x-32.;
   float lip=1.-step(.5,abs(U.y-1.)),body=step(1.5,U.y);
   vec3 fleck=texture2D(weather,st*14.216+batch).rgb;
   vec3 glaze=batch<.44?vec3(.191,.255,.242):batch<.73?vec3(.464,.441,.38):batch<.86?vec3(.251,.152,.085):vec3(.104,.128,.127);
   vec3 bisque=mix(vec3(.491,.431,.339),vec3(.329,.239,.178),fract(batch*8.771));
   albedo=mix(glaze,bisque,body+.56*lip)*(.82+.249*fleck.g+.34*grain.r)*(.7+.387*fract(batch*5.626));
   color=vec3(.94,.91,.87);
   props.xy=vec2(.5)+(props.xy-.5)*.137+(fleck.rg-.5)*(.093+.391*body);
   rough=.32+.212*grain.b+.295*body-.103*lip;metal=.036+.091*lip;
   design=.629+.381*ao;
 }
 #endif
 #if defined(GIRDERS)||defined(RAIL)
  ${ms}
 #endif
 #ifdef EMIT
 return vec3(1.25,.907,.531)*mix(circuit.x,circuit.y,step(-43.,P.z))*(.832+.168*macro.g)*(1.+.94*storm);
 #endif
 #ifdef BATTEN
 if(abs(P.x+15.8)<.075&&abs(P.y-.867)<.023&&abs(P.z+43.5)<6.076){
    float span=min(abs(P.z+41.6),abs(P.z+46.1));
    float power=mix(circuit.x,circuit.y,step(-44.,P.z));
    float lamp=1.-smoothstep(.479,.58,span);
    float activeTube=lamp*power*(1.-smoothstep(.436,.552,span));
    vec3 off=vec3(.246,.238,.189)*(.367+.471*light.r+.32*day);
    return off+activeTube*vec3(1.357,1.488,1.389)*(.759+.56*grain.r);
 }
 #endif
 #ifdef WARDSTEEL
 // The lower intake door still carries its hospital enamel above the kick plate.
 if(P.x< -12.85&&P.x> -14.68&&abs(P.z+39.14)<.24&&P.y<.616){
    vec2 at=vec2(dot(vec2(-P.x-12.915,-P.z-39.011),vec2(.988771,.149438)),P.y+1.795);
    float edge=min(min(abs(at.x),abs(at.x-1.73)),min(abs(at.y-.243),abs(at.y-2.323)));
    float lock=length((at-vec2(1.55,1.05))*vec2(1.45,1.07));
    vec3 fleck=texture2D(weather,at*5.21+grain.rg*.083).rgb;
    vec3 trail=texture2D(weather,at*vec2(1.429,.213)+.061*grain.b).rgb;
    float etch=.293*trail.r+.216*grain.r+.157*fleck.g+.165*albedo.r+.194*macro.g+.088*trail.b;
    etch+=.138*(1.-smoothstep(.019,.157,edge))+.174*(1.-smoothstep(.015,.237,lock));
    etch+=.126*(1.-smoothstep(.174,.64,at.y));
    float spot=smoothstep(.632,.665,etch);
    float feather=1.-smoothstep(.002,.036,abs(etch-.648));
    vec3 glaze=mix(vec3(.147,.178,.153),vec3(.299,.342,.279),smoothstep(1.02,1.036,at.y))*(.671+.45*grain.r+.25*fleck.b);
    glaze*=.831+.351*trail.r;
    glaze*=1.-.42*(1.-smoothstep(.015,.072,edge));
    glaze=mix(glaze,vec3(.411,.328,.192),.89*feather);
    albedo=mix(glaze,albedo*vec3(.752,.716,.747),spot);
    color=vec3(1.09,1.046,1.);
    rough=.48+.234*spot;
    metal=.217+.394*spot;
    props.xy=mix(vec2(.5)+.147*(fleck.rg-.5),props.xy,.214+.565*spot+.185*feather);
 }
 #endif
 #ifdef STUCCO
 float wash=texture2D(weather,vec2(dot(P.xz,vec2(1.,1.))*.12,P.y*.019)).g;
 float marks=texture2D(detail,st*.713).r;
 design=.72+.23*wash+.39*marks+.092*grain.g;
 float gasket=1.-smoothstep(.01,.082,abs(fract((P.y+1.77)*.612)-.5));
 design*=1.-.067*gasket;
 if(P.x>16.12&&P.x<27.37&&P.z< -40.88&&P.z> -57.12&&P.y< -8.07){
    float walls=1.-smoothstep(.34,.78,abs(n.y));
    float inside=smoothstep(16.99,17.48,P.x)*(1.-smoothstep(26.66,27.,P.x));
    inside*=smoothstep(41.,41.26,-P.z)*(1.-smoothstep(56.78,57.05,-P.z));
    float rel=P.y+11.02;
    vec2 wallUV=vec2(P.x-P.z,rel);
    vec3 stains=texture2D(weather,wallUV*vec2(.811,.197)+.05*grain.rg).rgb;
    float tide=1.-smoothstep(1.046,1.064,rel+(grain.r-.5)*.021);
    float mold=smoothstep(.319,.692,.633*stains.r+.35*grain.g+.29*macro.g-.23*rel);
    float chips=smoothstep(.542,.656,.57*grain.g+.368*stains.b+.262*albedo.r);
    vec3 enamel=vec3(.213,.313,.297)*(.744+.376*stains.r+.263*marks);
    float frieze=1.-smoothstep(.031,.034,abs(rel-1.114)+.019*(grain.b-.5));
    albedo=mix(albedo,enamel,walls*tide*inside*(1.-.907*chips));
    albedo=mix(albedo,vec3(.282,.131,.061),walls*frieze*inside*(1.-chips));
    albedo*=1.-walls*(.364*mold+.393*(1.-smoothstep(.008,.272,rel)));
    float floor0=1.-smoothstep(.01,.076,abs(rel));
    if(floor0>.01&&inside>.01){
       vec2 coord=P.xz/.447;
       vec2 f=abs(fract(coord+.5)-.5);
       float m=1.-smoothstep(.003,.012+.296*fwidth(coord.x),min(f.x,f.y));
       float border=1.-smoothstep(.013,.036,abs(abs(P.x-22.)-3.96));
       float var0=fract(52.982*fract(dot(floor(coord),vec2(.06711056,.00583715))));
       vec3 fleck=texture2D(detail,P.xz*1.49).rgb;
       vec3 ceramic=vec3(.286,.305,.303)*(.49+.667*fleck.g+.291*var0+.209*grain.g);
       ceramic*=1.-.351*m-.418*border;
       albedo=mix(albedo,ceramic,floor0*inside*.898);
       props.xy=mix(props.xy,vec2(.5)+.21*(props.xy-.5)+.104*(fleck.rb-.5),floor0);
       rough=mix(rough,.286+.26*stains.r,floor0);metal=.257*floor0;
    }
 }
 #endif
 ${vs}
 vec3 bump=bumpNormal(n,st,props.xy,.95);
 float slick=0.,beads=0.;
 #if !defined(FOREST) && !defined(FLEET) && !defined(CABLE) && !defined(EMIT)
   vec2 filmUV=st;
   #ifdef ROCK
   if(style>249.5)filmUV=U*1.836;
   #endif
   float pore=sat(.786-.613*metal);
   vec4 soaked=rainCoat(P,n,bump,filmUV,pore,rainOpen(P),d,beads);
   bump=soaked.xyz;slick=soaked.w;
   albedo*=1.-slick*(.266+.186*pore);
   albedo*=1.-beads*.121;
   rough=mix(rough,.071+.107*pore,.864*slick);
 #endif
 float facet=max(.0,dot(bump,solar));
 float fr=pow(1.-sat(dot(bump,V)),3.35);
 vec3 R=reflect(-V,bump);
 float wet=.34+.5*(1.-rough)+.14*macro.g;
 float h=smoothstep(-.42,.53,bump.y);
 float rim=pow(sat(dot(R,solar)),mix(130.,13.,rough));
 float vis=sat(.16+.83*sqrt(max(.0,light.x)));
 vec3 soft=mix(vec3(.513,.586,.678),vec3(.167,.21,.239),storm)*(.67+.38*h)*vis;
 soft+=day*vec3(.867,.702,.545)*sqrt(max(.0,light.y/1.65));
 soft+=flash*vec3(.58,.64,.73)*(.54+.46*vis);
 vec3 sunlight=vec3(1.196,1.034,.815)*lit*sqrt(facet);
 vec3 illum=soft+sunlight;
 #ifdef WING
 illum+=treatmentLights(P,bump,V);
 #endif
 float hearth=exp(-sq((P.x+15.73)*.251)-sq((P.y-3.29)*.59));
 hearth*=exp(-sq((P.z+39.)*.349))*circuit.y+exp(-sq((P.z+48.7)*.335))*circuit.x;
 float house=(1.-smoothstep(5.22,7.13,abs(P.x+17.81)))*(1.-smoothstep(8.39,10.14,abs(P.z+43.)));
 float stormFill=house*smoothstep(.283,.912,storm);
 float opening=smoothstep(1.382,1.923,P.y)*(1.-smoothstep(4.64,5.04,P.y));
 float sidelight=max(.0,dot(bump,normalize(vec3(.57,.683,-.733))));
 illum+=stormFill*vec3(.209,.316,.398)*(.274+.973*sidelight)*(.46+.537*vis);
 illum+=hearth*vec3(.724,.513,.349)*(1.+1.53*storm);
 if(house>.0001){
    // Warm light spills out under the steel canopy and grazes the ribbed lintel.
    vec3 K=vec3(-12.524,.631,-40.)-P;
    K.z-=clamp(K.z,-.41,.41);
    float glow=.43+.57*max(.0,dot(bump,normalize(K)));
    float lampRoom=exp(-sq((P.x+15.91)*.417)-sq((P.z+46.847)*.327)-sq((P.y-.73)*.74));
    illum+=house*(.28+.94*circuit.y)*vec3(1.089,.663,.314)*glow/(.208+2.7*dot(K,K));
    illum+=house*circuit.x*vec3(.672,.647,.487)*lampRoom;
 }
 #ifdef RECEPTION
 if(abs(P.x+17.8)<5.1&&P.y<-.9){
    vec2 g=vec2(P.x,-P.z);
    vec2 legs=abs(g-vec2(-21.69,41.537))-vec2(.25,.423);
    float toes=exp(-dot(legs,legs)*79.);
    vec2 cart=abs(g-vec2(-16.38,43.359))-vec2(.442,.182);
    float wheels=exp(-dot(cart,cart)*102.);
    float desk=exp(-sq((P.x+21.718)*2.173)-sq((P.z+41.644)*1.261));
    vec2 post=max(vec2(0.),abs(g-vec2(-21.69,42.041))-vec2(.338,.19));
    float file=exp(-dot(post,post)*183.);
    float bridge=exp(-sq((P.x+16.38)*2.11)-sq((P.z+43.356)*3.19));
    float nearWall=smoothstep(4.21,4.773,abs(P.x+17.8));
    float skirt=(1.-smoothstep(.092,.341,abs(P.z+43.94)))*(1.-smoothstep(-15.4,-15.03,P.x));
    illum*=max(.156,1.-.64*toes-.713*wheels-.533*desk-.517*file-.523*bridge-.617*nearWall-.493*skirt);
    float pad=exp(-sq((P.x+13.411)*.82)-sq((P.z+40.)*.972));
    design*=(1.-.235*pad)*(.671+.426*grain.r+.317*macro.r);
 }
 #endif
 vec3 col=albedo*color*design*illum*(.838+.327*macro.g)*mix(.36,1.,ao);
 col+=lit*vec3(1.,.934,.79)*wet*rim*(.12+.38*metal);
 col+=soft*(.048+.148*metal)*fr*wet;
 ${Bs}
 if(pane>.5){
   float sky=smoothstep(-.19,.31,R.y);
   vec3 paint=vec3(.051,.067,.07)*(.57+.69*macro.g);
   vec3 cloud=vec3(.27,.383,.431)*(.561+.389*grain.r)*(.48+.72*sky);
   col=mix(paint,cloud,.39+.49*fr)*(1.-storm*.78);
   col+=hearth*vec3(.129,.078,.042)+flash*.43+lit*rim*.42;
   if(house*opening>.002){
     // The far side of the room sits behind the glass in both eyes. Project
     // the view ray onto the ceiling and rear partitions, not onto the pane.
     vec3 viewRay=-V;
     vec3 inverseRay=sign(viewRay)/max(abs(viewRay),vec3(.0001));
     vec3 walls=vec3(-17.8,3.15,-43.)+sign(viewRay)*vec3(5.04,1.41,8.48);
     vec3 meters=(walls-P)*inverseRay;
     float distIn=min(8.37,min(meters.x,min(meters.y,meters.z)));
     vec3 behind=P+viewRay*max(.017,distIn);
     vec3 diffuser=vec3(-15.79,3.36,P.z>-43.?-38.536:-49.289);
     vec3 offset=diffuser-behind;
     float warm=exp(-dot(offset*vec3(.146,.411,.233),offset*vec3(.146,.411,.233)));
     vec3 toward=diffuser-P;
     float l=max(.0,min(distIn,dot(toward,viewRay)));
     vec3 delta=toward-viewRay*l;
     float penumbra=exp(-.371*dot(delta,delta));
     float ell=exp(-6.82*dot(delta*vec3(1.,1.791,.87),delta*vec3(1.,1.791,.87)));
     float scratches=texture2D(weather,vec2(P.x-P.z,P.y)*vec2(2.77,.347)).r;
     float lightState=mix(circuit.x,circuit.y,step(-43.,P.z));
     vec3 backing=vec3(.591,.334,.177)*warm*(.572+.537*macro.r+.427*grain.g);
     backing+=vec3(.453,.281,.14)*penumbra+vec3(1.31,.998,.49)*ell;
     col+=house*opening*backing*lightState*(.214+1.16*storm)*(.891-.532*fr)*(.784+.38*scratches);
   }
 }
 #if defined(RAIL) || defined(GIRDERS)
   ${hs}
 #endif
 // Broken upper storey. Catch the remaining interior light on torn beams
 // and salvageable plaster, leaving the exposed corners cool and readable.
 if(stormFill>.001){
   float grazed=pow(1.-sat(dot(V,bump)),2.);
   float edge=max(.0,dot(bump,vec3(.67,.56,-.443)));
   col+=stormFill*vec3(.073,.127,.152)*(.11+.56*edge+.41*grazed)*(.28+.72*ao)*(.518+.51*grain.g);
   col+=hearth*opening*stormFill*vec3(.33,.197,.069)*(.203+.31*sidelight+.89*grain.g);
 }
 vec3 extraBeam=beamValue*(albedo*color*.962+vec3(.048,.042,.031));
 #ifdef ROCK
 extraBeam*=vec3(.97,.952,.906)*(.31+1.086*ao);
 col*=.53+.47*smoothstep(-.009,.074,settled.x);
 #endif
 col+=extraBeam;
 if(slick>.001)col+=clearWater(P,bump,V,slick,beads,rough,lit,beamValue,vis);
 col+=redLight(P,bump)*.39;
 return col;
}
#endif
void main(){
 #ifdef BANKCUT
 // Volume cut for the embedded plant. The ridge can still be seen from the highway.
 if(P.z>18.317&&P.z<29.526&&P.x>9.774&&P.x<15.578&&P.y< -1.698&&P.y> -6.22)discard;
 #endif
 vec3 V=normalize(cameraPosition-P);
 float d=length(P-cameraPosition);
 vec3 n=normalize(N);
 if(dot(n,V)<0.)n=-n;
 #if defined(PAVEMENT) || defined(SOIL)
 if(n.y<0.)n=-n;
 #endif
 float sunny=day*pcfSun(P,n);
 float light=localBeam(P);
 #ifdef PAVEMENT
 vec3 c=pavement(V,n,d,sunny,light);
 #elif defined(SOIL)
 // The buried subgrade sits several centimetres above the virtual clip plane.
 // Leave the actual banks in the mirror but open a slot for the full road.
 if(mirrorPass>.5&&abs(U.y)<3.265)discard;
 vec3 c=vec3(0.);
 vec3 face=normalize(cross(dFdx(P),dFdy(P)));
 // Grade the change from wind-blown grass to exposed soil on interpolated
 // normals. The geometric triangle normal would outline the entire mesh.
 float grade=abs(n.y);
 if(grade<.813)grade+=.162*(texture2D(weather,P.xz*.712+P.y*.146).b-.5);
 float steep=1.-smoothstep(.293,.716,grade);
 if(steep>.999)c=bankFace(face,light);
 else{
    c=terrain(V,n,d,sunny,light);
    if(steep>.001)c=mix(c,bankFace(face,light),steep);
 }
 #else
 vec3 c=material(V,n,d,sunny,light);
 #endif
 #ifdef HILLS
 // Suppress light only on the backdrop. Overlapping strips in the playable
 // verge must not apply different grades to the same square centimetre.
 c=distantHills(c,P,d)*(1.-.58*storm*smoothstep(14.,52.,d));
 #endif
 #if defined(SOIL)||defined(PAVEMENT)
    vec2 groundUV=(vec2(P.x,-P.z)-vec2(-16.,39.))/vec2(24.,58.);
    if(all(lessThan(abs(groundUV-.5),vec2(.5)))){
      float boundary=smoothstep(.0,.017,.5-max(abs(groundUV.x-.5),abs(groundUV.y-.5)));
      c*=1.-boundary*texture2D(crushMap,groundUV).r;
    }
 #endif
 #ifndef FLEET
 if(storm>.17&&P.z< -13.&&P.z> -93.)c+=incident6(P,n)*(.052+c*.517);
 #endif
 float alpha=1.;
 #ifdef GLASS_BOX
  vec2 frosting=vec2(P.x-P.z,P.y);
  vec3 filmDust=texture2D(weather,frosting*vec2(2.65,.157)).rgb;
  vec3 spots=texture2D(weather,frosting*3.16).rgb;
  float bead=smoothstep(.542,.667,mix(filmDust.g,spots.g,.57));
  float angle=pow(1.-sat(dot(n,V)),2.1);
  float gable=step(P.x,-22.342)*step(-22.762,P.x)*step(abs(P.z+45.56),5.47)*step(P.y,1.08);
  alpha=.143+.161*filmDust.r+.162*bead+.452*angle;
  alpha*=1.-.592*gable;
  if(gable>.5) {
    vec2 cells=abs(vec2(abs(P.z+45.56)-4.,P.y-.088));
    float edges=max(smoothstep(1.02,1.342,cells.x),smoothstep(.41,.669,cells.y));
    alpha+=.078*edges+.105*bead;
    c+=vec3(.082,.109,.119)*day*(.632+.451*filmDust.g);
  }
  c+=vec3(.23,.237,.213)*bead*(.216+.768*day+.36*light);
 #endif
 vec3 haze=storm*.81*torchAir(P,cameraPosition);
 #ifdef WING
 haze+=facilityAir(cameraPosition,P,circuit)+(.8-.67*storm)*torchAir(P,cameraPosition);
 #endif
 gl_FragColor=vec4(film(worldMist(c,d)+haze),alpha);
}`;var oe={...no,...v1,...cs,...Xe,...Y1,clock:{value:0},seconds5:{value:0},age5:{value:0},cloudEdge:{value:0},storm:{value:0},flash:{value:0},beam:{value:0},crushMap:{value:null},faultAtlas:{value:null},canopy:{value:null},head:{value:new Ue.Vector3},lamp:{value:new Ue.Vector3},dir:{value:new Ue.Vector3},red:{value:new Ue.Vector3},mist:{value:null},circuit:{value:new Ue.Vector2(1,1)}},xa=`
varying vec3 P,N,origin;
varying vec2 U;
varying float style;
#ifdef RAILLIGHT
varying vec3 heldEnergy;
varying float buckling;
#endif
#ifdef ROCK
varying vec2 settled;
#endif
#ifdef LIT
varying vec2 vLightUV;
varying vec3 vBounce;
#endif
`,bo=xa+mo+`
#ifdef RAILLIGHT
attribute vec3 staticRGB;
#endif
#ifdef SOIL
${Oe}
varying vec2 vWindShade;
#endif
#ifdef LIT
attribute vec2 bakeUV;
attribute vec3 bounceRGB;
#endif
void main(){
 vec3 p=position,n=normal;
 deform(p,n,style,origin);
 #ifdef RAILLIGHT
 int railKey=int(jointID+.1);
 vec2 bendState=texelFetch(transforms,ivec2(4*(railKey%256)+3,railKey/256),0).xy;
 buckling=bendState.x;
 heldEnergy=mix(vec3(.80,.015,.927),staticRGB*staticRGB,bendState.y*(1.-smoothstep(.081,.723,buckling)));
 #endif
 #ifdef ROCK
 int key6=int(jointID+.1);
 vec4 heel=texelFetch(transforms,ivec2(4*(key6%256)+3,key6/256),0);
 settled=vec2(p.y-heel.z,heel.x);
 #endif
 P=(modelMatrix*vec4(p,1.)).xyz;
 #ifdef SOIL
   vec3 force=fieldWind(P.xz,clock,seconds5);
   vWindShade=penumbraUV(P.xz,force.xy,force.z);
 #endif
 N=normalize(mat3(modelMatrix)*n);
 U=uv;
 #ifdef CABLE
 float radius=max(0.,min(.107,length(P-cameraPosition)*.00077)-.027);
 P+=N*radius;
 #endif
 #ifdef LIT
 vLightUV=bakeUV;vBounce=bounceRGB;
 #endif
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 #ifdef WARD
 P=p;N=n;
 #endif
}`,Ho=xa+`
uniform float clock,seconds5,storm,flash,beam,kind,cloudEdge;
uniform sampler2D mist,skin,relief,detail,nDetail,weather,staticLight;
uniform vec3 lamp,dir,red,tint;
uniform float repeatScale;
${ts}
${Zt}
float sq(float a){return a*a;}
float sat(float a){return clamp(a,0.,1.);}
float field(vec2 p){return texture2D(mist,p).r;}
vec3 film(vec3 c){
  c=max(vec3(.003,.005,.006),c);
  // Restrained split tone. Preserve neutral whites and the colour of emitters.
  float Y=dot(c,vec3(.237,.684,.079));
  float cool=1.-smoothstep(.083,.49,Y);
  float warm=smoothstep(.311,.731,Y)*(1.-smoothstep(.712,1.043,Y));
  float amount=1.-smoothstep(.562,1.137,max(max(c.r,c.g),c.b)-min(min(c.r,c.g),c.b));
  c=mix(vec3(Y),c,.958+.042*(1.-amount));
  c*=vec3(1.)+amount*(vec3(-.032,.005,.051)*cool+vec3(.029,.008,-.035)*warm);
  c+=vec3(.002,.004,.006)*cool;
  return min(c,vec3(.776))+.224*(1.-exp(-max(c-.776,vec3(0.))*4.464));
}
vec3 gi(){
 #ifdef RAILLIGHT
 return heldEnergy;
 #endif
 #ifdef LIT
 vec3 e=vLightUV.x>0.?texture2D(staticLight,vLightUV).rgb:vBounce;
 return e*e;
 #else
 return vec3(.79,.012,1.);
 #endif
}
vec3 bumpNormal(vec3 n,vec2 uv0,vec2 encoded,float strength){
 vec3 p1=dFdx(P),p2=dFdy(P);
 vec2 uv1=dFdx(uv0),uv2=dFdy(uv0);
 vec3 a=cross(p2,n),b=cross(n,p1);
 vec3 T=a*uv1.x+b*uv2.x;
 vec3 B=a*uv1.y+b*uv2.y;
 float scale=inversesqrt(max(max(dot(T,T),dot(B,B)),1e-17));
 vec2 xy=(encoded-.5)*strength*2.;
 return normalize(n+(T*xy.x-B*xy.y)*scale);
}
${Qr}
uniform sampler2D crushMap;
vec3 redLight(vec3 point,vec3 n){
 vec3 v=red-point;float d=length(v);
 float f=max(0.,dot(n,v/(d+.001)));
 float flicker=.914+.074*sin(6.6*clock);
 return vec3(1.,.105,.034)*flicker*(.19+.81*f)/(1.+d*d*3.8);
}`,Qi=Ho+po+`
uniform float lightning;
void main(){
 vec3 r=normalize(P-cameraPosition);
 float t=clock*.0027;
 float z=max(r.y,0.);
 vec2 uv=vec2(-r.z,r.x)*.149/(z+.155);
 vec3 billow=texture2D(skin,uv+vec2(.19+t,.34)).rgb;
 vec3 stretch=texture2D(skin,uv*vec2(.74,1.96)+billow.r*.027+t).rgb;
 float density=dot(stretch.xy,vec2(.61,.26))+.16*billow.b+.029;
 float cloud=smoothstep(.42,.655,density)*(.85-.34*z)*smoothstep(.0,.09,z);
 vec3 sky=mix(vec3(.85,.872,.84),vec3(.275,.408,.474),(pow(max(.026,r.y+.033),.51)-.159)*1.172);
 vec3 clouds=mix(vec3(1.,.97,.89),vec3(.54,.585,.58),smoothstep(.43,.82,density));
 vec3 bg=mix(sky,clouds,cloud);
 // Real terrain rings carry the mountain horizon. Only moisture below
 // the valley remains in the sky dome, without a seam at the north pole.
 bg=mix(bg,vec3(.458,.515,.531),1.-smoothstep(-.159,-.033,r.y));
 // The cloud front crosses the same world-space wind field as the trees.
 // Even at the last horizon it keeps a luminous, receding daylit edge.
 float tCross=clamp(seconds5/17.,0.,1.);
 float age=.694*tCross+.306*tCross*tCross;
 float ink=mix(cloudEdge,1.672,age);
 float under=smoothstep(7.1,16.3,seconds5);
 // Use a slower celestial drift for the bright clouds. Fine filaments swirl
 // around the low pressure core faster when the first roof sheets break.
 float roll=.0101*clock+.0057*max(0.,seconds5-3.);
 float gash=.015*sin(.52*clock+1.2*r.z)+.014*sin(3.*r.x+4.8*r.y-.49*clock);
 vec3 sum=vec3(0.);float through=1.;
 #ifdef MOBILE
 for(int n=0;n<2;n++){
 #else
 for(int n=0;n<4;n++){
 #endif
  #ifdef MOBILE
  float j=float(n)*2.91;
  #else
  float j=float(n)*1.47;
  #endif
  vec3 v=vec3(-r.z,r.x,r.y)+vec3(-cameraPosition.z-48.,cameraPosition.x,cameraPosition.y)/(153.+j*75.+j*j*6.5);
  vec2 a=vec2(.57*v.x+.81*v.y+.37*v.z,-.659*v.y+.715*v.z);
  vec2 q=a*vec2(.696,.724)+vec2(.37+j*.013,.514+j*.03+ink*.062);
  vec3 g=texture2D(skin,q-vec2(roll*.391,roll*.21)).rgb;
  vec3 b=texture2D(skin,q*vec2(1.18,1.985)+g.rb*.151+vec2(.76*roll,-.336*roll)).rgb;
  vec3 w=texture2D(skin,q*vec2(2.342,6.388)+g.br*.215+b.rg*.147+vec2(-2.76*roll+.1,.613*roll)).rgb;
  float path=-v.y+.829*v.z+.16*v.z*v.z-.588+ink+.027*j+gash;
  float body=path+.347*(g.r-.51)+.188*(b.r-.47)+.078*(w.r-.43)+.052*(w.g-.51);
  float cover=sat(smoothstep(-.026,.088,body)*.769+smoothstep(-.255,.138,body)*.422);
  float scrape=.75*w.r+.39*w.g+.29*b.r;
  float lit=pow(sat(scrape),4.)*exp(-abs(body)*5.2);
  float low=.47+.91*smoothstep(.216,.81,w.r*.42+b.r*.371+g.g*.359);
  vec3 layer=vec3(.024,.035,.046)+vec3(.076,.117,.132)*(.091+lit+.125*g.g+j*.052);
  float shaft=smoothstep(-.515,.927,r.x-.421*r.z);
  float bank=1.-smoothstep(-.083,.413,z+.182*(g.b-.5)+.14*(b.b-.5));
  vec3 gap=vec3(.173,.243,.299)*(.52+lightning*.534+flash*.613);
  layer=layer*low+vec3(.029,.052,.074)*(.52+.88*lightning+.46*flash)*low*under*(.9-.48*z);
  layer+=gap*storm*(.272+.728*shaft)*bank*(.563+.41*b.b+.24*w.g);
  // Keep the incoming bank translucent enough to silhouette the first
  // crossing aircraft. Only the downhill cue starts closing the sky.
  cover*=mix(.49,1.,smoothstep(0.,5.3,seconds5));
  sum+=through*layer*cover;through*=1.-cover;
 }
 bg=bg*through*(1.-storm*.467)+sum*(1.-.245*storm)+flash*(.097+stretch.g*.28);
 if(storm>.005)bg=mix(bg,stormAir(bg,P,length(P-cameraPosition)),storm);
 gl_FragColor=vec4(bg,1.);
}`;function Ci(e){return se({side:Ue.DoubleSide,transparent:!0,depthWrite:!1,uniforms:{...oe,skin:{value:e.field}},vertexShader:xa+`
 uniform float clock,storm,seconds5;
 void main(){
  P=position;U=uv;N=normal;
  float t=clock*.27;
  float a=dot(P,vec3(.019,.044,-.073));
  float f=(.16+.84*U.x*U.x)*(1.61+U.y*.011);
  float k=(1.42-1.06*smoothstep(-.7,15.,seconds5)+storm*.097*sin(clock*.517+U.y*.358))*U.y;
  P+=vec3(-k*.45,k*.395,-.5*cos(2.5*t+a*3.))+f*vec3(sin(t*1.17-a*.68),cos(a*.981-t*1.21),-sin(t+a));
  gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`,fragmentShader:Ho+`
 void main(){
  vec3 v=normalize(P-cameraPosition);
  vec2 a=vec2((-P.z-.21*P.y)*.019,(P.x*.27+P.y*.49)*.018);
  vec3 g=texture2D(skin,a+.001*clock).rgb;
  vec3 b=texture2D(skin,a*vec2(1.6,11.6)+g.r*.14-vec2(clock*.007,0.)).rgb;
  float f=pow(sat(b.r*.63+b.g*.41),4.);
  // The tendrils are the original wind geometry. Silhouette rays
  // traverse less material on their way through a narrow filament.
  // Let ash roll off its flanks instead of exposing a faceted outline.
  float flank=abs(dot(v,normalize(N)));
  float core=smoothstep(.091,.811,flank+.21*(b.g-.51));
  float fall=smoothstep(-.017,.077,U.x)*(1.-smoothstep(.53,.988,U.x));
  float extinction=mix(.16,1.,core)*(.26+.74*fall);
  float op=smoothstep(1.,5.2,seconds5)*(1.-.374*storm)*extinction*(.82+.45*g.r-.115*g.b);
  vec3 filamentColor=vec3(.033,.054,.061)+vec3(.11,.169,.157)*(.22*g.g+g.r*f*1.9);
  filamentColor=mix(filamentColor,vec3(.061,.087,.108),.19*storm*(1.-smoothstep(.075,.46,abs(v.y))));
  gl_FragColor=vec4(filamentColor,op*smoothstep(.271,.743,b.r+.067*g.r)*.873);
 }`})}var Es={GlassBright:[1,1.3,1.3],Glass:[.91,1,1],GlassDim:[.48,.7,.76],Frost:[.87,1.1,1.18],Bulb:[1.6,.81,.31],Warm:[.54,.27,.116],Dark:[.036,.046,.042]},Ei={Asphalt:["asphalt",2.08],Loam:["earth",1.16],Scree:["earth",1.16],Heath:["grass",43,[.855,.771,.64]],steel:["oxide",1.04,[1,.991,.931]],Guard:["oxide",1.04,[1,.991,.931]],Bolt:["oxide",1.04,[.99,1,.996]],Mast:["wood",1.78,[.53,.493,.428]],Conductor:["paint",1],Bracket:["rust",1.15,[.52,.495,.456]],Limestone:["wall",2.827,[1.096,1.047,.988]],Oxide:["rust",1.24,[.97,.789,.636]],Timber:["wood",1.43,[.724,.636,.515]],Floor:["slab",2.76],Sage:["wall",2.34,[.379,.544,.503]],Ivory:["wall",1.91,[1.31,1.27,1.18]],Iron:["paint",1.19,[.374,.348,.316]],Zinc:["paint",1.43,[.683,.692,.705]],Canvas:["oak",1.15,[.72,.68,.62]],salvia:["wall",1],scarp:["stone",1],fleet:["paint",1],PineTree:["bark",1.9,[.65,.58,.515]],SnagTree:["bark",1.2,[.69,.61,.54]],Settlement:["wall",6,[.72,.664,.571]]};function ks(e,t,o,a,l){if(e==="Void")return Ci(o);let[r,i=1,m=[1,1,1]]=t?[e,1,Es[e]]:Ei[e]||["wall",2.63],B=t?Es[e]?3:e==="Surface"?4:/Steel|Iron|Copper|Hoist|Boom|Trim/.test(e)?2:1:0,n={};t&&(n.WARD=1),t&&e!=="Surface"&&(B===3?n.WARD_LIGHT=1:n.WARD_METAL=B===2?1:0),a.attributes.bakeUV&&(n.LIT=1),l&&(n.BODY=1),Z&&(n.SIMPLE_PCF=1,n.MOBILE=1);let f=e==="Asphalt",c=e==="Loam"||e==="Scree";t||(f&&(n.PAVEMENT=1),c&&(n.SOIL=1),(e==="Guard"||e==="Bolt")&&(n.GIRDERS=1),a.attributes.staticRGB&&(n.RAILLIGHT=1),e==="steel"&&(n.RAIL=1),e==="salvia"&&(n.SALVIA=1),e==="scarp"&&(n.ROCK=1),e==="fleet"&&(n.FLEET=1),e==="Conductor"&&(n.CABLE=1),(e==="Mast"||e==="Bracket"||e==="Conductor")&&(n.POWERLINE=1),e==="Mast"&&(n.TIMBER_POLE=1),(e==="Glass"||e==="Pane")&&(n.TINTED=1),e==="Glass"&&(n.GLASS_BOX=1),e==="Floor"&&(n.RECEPTION=1),e==="Filament"&&(n.EMIT=1),e==="Ivory"&&(n.BATTEN=1),e==="Iron"&&(n.CHIPS=1),e==="Limestone"&&(n.STUCCO=1),e==="Oxide"&&(n.WARDSTEEL=1),/^(Limestone|Floor|Iron|Zinc|Sage|Timber|Glass|Oxide|Ivory)$/.test(e)&&(n.WING=1),n.WING&&delete n.SIMPLE_PCF,e.endsWith("Tree")&&(n.FOREST=1),/Heath|Loam|Scree|Settlement/.test(e)&&(n.HILLS=1),/Heath|Loam|Scree/.test(e)&&(n.BANKCUT=1),!l&&!f&&!c&&!/Tree|Guard|Bolt|Conductor/.test(e)&&(n.PERP=1));let p=n.RAIL||n.GIRDERS?"peel":e==="scarp"?"talus":f?"road":c?"grass":"slab",s={utility:{value:!t&&/^(Mast|Conductor|Bracket)$/.test(e)?e==="Conductor"?2:1:0},transforms:{value:l},staticLight:{value:o[t?"inLight":"outLight"]},speckMetal:{value:o.rust},nSpeckMetal:{value:o.nrust},skin:{value:o[r]||o.mist},relief:{value:o["n"+r]||o.mist},detail:{value:o[p]},nDetail:{value:o["n"+p]},aggregate:{value:o[f?"earth":"stone"]},nAggregate:{value:o[f?"nearth":"nstone"]},weather:{value:o.field},thatch:{value:o.thatch5},sward:{value:o.sward},duff:{value:o.duff},kind:{value:B},tint:{value:new Ue.Vector3(...m)},repeatScale:{value:i}},x=t?Jr+(e==="Surface"?ha+ls:us).replaceAll("cameraPosition","roomPoint(cameraPosition)").replaceAll("localBeam(P)","localBeam(worldPoint(P))").replaceAll("redLight(P,","redLight(worldPoint(P),").replaceAll("redLight(worldPoint(P),n)","redLight(worldPoint(P),worldAxis(n))").replaceAll("normalize(lamp-P)","normalize(roomPoint(lamp)-P)").replaceAll("reflection(env,P,","reflection(env,worldPoint(P),"):po+et+x1+(f?ha+ps:c?gs:"")+Cs;return se({defines:n,uniforms:{...oe,...s},vertexShader:bo,fragmentShader:Ho+x,side:n.GLASS_BOX?Ue.FrontSide:Ue.DoubleSide,transparent:!!n.GLASS_BOX||e==="Surface",depthWrite:!n.GLASS_BOX})}function zs(e){let t=new Ue.Mesh(new Ue.SphereGeometry(934,32,17),se({defines:Z?{MOBILE:1}:{},vertexShader:bo,fragmentShader:Qi,side:Ue.BackSide,depthWrite:!1,uniforms:{...oe,utility:{value:0},skin:{value:e.field}}}));return t.renderOrder=10,t.frustumCulled=!1,t}function Ms(e){return e.split(" ").flatMap(t=>[t,"n"+t]).join(" ")}var Ps={ward:"mist inLight "+Ms("Tile Iron Plaster Steel Trim Deck Edge Enamel Sling Hoist Boom Copper"),vale:"mist field crowns5 conifer thatch5 sward groundcover duff outLight "+Ms("asphalt grass earth wall rust wood road paint oak slab bark stone talus oxide peel")};import*as Ts from"./lib/three.module.min.js";function Ls(){let e=document.createElement("canvas"),t=2;e.width=1024*t,e.height=1024*t;let o=e.getContext("2d",{alpha:!1}),a="#d0c5a5",l="#183735",r="#202623",i="#862e20";function m(w,d,h,A,b){o.fillStyle=b,o.fillRect(w,d,h,A)}function B(w,d,h,A,b,z=-Math.PI,Q=Math.PI){o.beginPath(),o.arc(w,d,h,z,Q),o.lineWidth=b,o.strokeStyle=A,o.stroke()}function n(w,d,h,A,b,z=r,Q=700,y="Arial"){o.fillStyle=z,o.font=Q+" "+b+"px "+y,o.fillText(h,w,d,A)}let f=(w=0,d=0)=>o.setTransform(t,0,0,t,w*t,d*t);f(),m(0,0,1024,1024,r),o.textAlign="center",o.textBaseline="middle",[["B 01","PUMP ROOM","SERVICE   PASSAGE"],["A 02","HYDROTHERAPY","INPATIENT   WARD"],["R 02","RIVER WALK","MAINTENANCE   ACCESS"],["B 01","PUMP ROOM","TO   SERVICE   PASSAGE"]].forEach(([w,d,h],A)=>{f(A%2*512,Math.floor(A/2)*256);let b=A===2?"#493729":l;m(0,0,512,256,b),m(8,10,496,236,a),m(11,13,490,230,b),m(36,36,103,41,a),n(88,58,w,83,32,r),n(315,58,"N O R T H    F O R K",311,24,a,600),m(36,92,440,3,a),n(256,143,d,436,66,a),n(256,207,h,415,24,"#c1b692",600);for(let z of[23,489])for(let Q of[23,233])B(z,Q,5.8,"#10130e",4.2),B(z,Q,3.1,"#816952",5.8),m(z-4,Q-1,8,2,r)}),f();let p=o.createLinearGradient(512,513,514,603);p.addColorStop(0,"#715533"),p.addColorStop(.04,"#d4c098"),p.addColorStop(.22,"#bea77a"),p.addColorStop(.71,"#a99165"),p.addColorStop(.96,"#978664"),p.addColorStop(.99,"#56462a"),m(512,512,512,93,p);for(let w=514;w<602;w++)m(512,w,512,1,"rgba(46,25,10,"+(.023+.045*Math.abs(Math.sin(w*593.312)))+")");for(let w=0;w<3;w++){let d=768+(w-1)*163;n(d+1,560,["INLET","FILTER","RETURN"][w],115,49,"#d0c6a8"),n(d,558,["INLET","FILTER","RETURN"][w],115,49,r),w<2&&m(d+81,519,1,75,"#786742")}f(256,768);let s=o.createRadialGradient(-42,-59,19,0,0,244);s.addColorStop(0,"#d9d0b6"),s.addColorStop(.73,"#c8bfa4"),s.addColorStop(.88,"#b1a487"),s.addColorStop(.949,"#857754"),s.addColorStop(.998,"#413a2c"),m(-256,-256,512,512,s),B(0,0,240,"#756655",12),B(0,0,225,"#7f725a",1.4),B(0,0,231,r,3),B(0,0,221,i,11,1.25-Math.PI/2,2.13-Math.PI/2),B(0,0,185,r,1.7,-2.13-Math.PI/2,2.13-Math.PI/2);for(let w=0;w<=50;w++){let d=w*.0852-2.13;o.save(),o.rotate(d),m(w%5?-1.3:-2.5,-219,w%5?2.6:5,w%5?18:34,w>=40?i:r),o.restore(),w%5===0&&n(155*Math.sin(d),-155*Math.cos(d),String(w*4),54,27,w>=40?i:r)}n(0,-74,"NORTH  FORK",147,23),n(0,-43,"SERIES  621",152,16,r,500),n(0,87,"psi",127,39,i),n(0,115,"100 kPa  =  14.50 psi",172,12,r,500),n(0,-112,"P R E S S U R E",162,13,r,600),n(0,144,"TESTED    6  \u2022  72",185,17,r,500),n(0,174,"CLASS  1.6",122,14);for(let w of[-61,61])B(w,20,9,r,4),m(w-6,19,12,2,r);f();for(let w=0;w<2;w++)f(512,610+w*207),m(0,0,512,202,"#867963"),m(3,3,506,196,"#c1b697"),m(10,10,492,182,r),m(13,13,486,176,a),n(256,38,"N O R T H   F O R K    /    M E C H A N I C A L",400,17,r),m(26,60,460,2,r),n(156,107,"P\u20130"+(w+1),216,69,w?"#2f3d40":"#682f24"),m(269,67,2,77,r),n(373,85,"RECIRCULATION",190,20),n(373,114,w?"RESERVE":"PRIMARY",189,23,r,800),m(26,145,460,2,r),n(256,168,"SER.  RF 72 \u2013 04"+(w+7)+"    \u2022    INSTALLED   JUN  1972",426,16);f();let x=77372,g=()=>(x=Math.imul(x,1664525)+1013904223>>>0)/4294967296;for(let w=0;w<6304;w++){let d=g()*6.283,h=236-72*g()**4;m(256+h*Math.cos(d),768+h*Math.sin(d),g()*3.6+1,g()*5.1+.6,"rgba(58,28,7,"+(.234*g()+.023)+")")}for(let w=0;w<33762;w++){let d=g()*1024,h=g()*1024,A=h<512&&Math.min(d%512,512-d%512,h%256,256-h%256)<19;m(d,h,g()*2.8,g()*(A?8:3),A?"rgba(67,38,17,.64)":w%2?"rgba(39,22,17,.159)":"rgba(225,203,171,.14)")}let v=new Ts.CanvasTexture(e);return v.flipY=!1,v.anisotropy=4,v}var ba=`
float gaugeAngle(float j,bool pump){
 // The filter consumes pressure. Let inlet, filtered and return lines drop
 // in sequence, with the downstream pressure trailing the check valves.
 float psi=pump?82.-6.*(j-3.):80.-12.*j-7.*max(.0,j-1.);
 float a=psi*.0213-2.13;
 float k=pump?j*.104-.637:j;
 float relief=smoothstep(6.4+.35*k,11.4+.44*k,seconds5);
 float hum=.023*sin(clock*5.72+j*3.146)+.012*sin(clock*13.729+j*2.104)+.041*sin(clock*.809+j);
 return max(-2.13,mix(a+hum,-2.112+.011*sin(j)+.005*sin(clock*.911+j),relief));
}
`,Is=`
 // The cabinet is printed on the leaf, which may be travelling on a track.
 // Use undeformed local space for both the lettering and the worn edges.
 vec2 uv;
 vec3 p0=origin;
 float rim=0.,printShade=1.;
 if(kind<12.5){
    if(p0.x>13.734&&p0.x<13.763){
      vec2 q=vec2(((p0.z>21.772?22.755:20.789)-p0.z)/.388,(-5.4375-p0.y)/.153)+.5;
      uv=(vec2(512.,610.+207.*step(p0.z,21.772))+clamp(q,.005,.995)*vec2(512.,202.))/1024.;
      rim=smoothstep(.431,.492,max(abs(q.x-.5),abs(q.y-.5)));
    }else if(p0.x>10.32&&p0.x<10.527){
      vec2 q=vec2((25.362-p0.z)/.922,(-4.1675-p0.y)/.075)+.5;
      printShade=.723+.174*guide.r+.212*smoothstep(.33,.717,rivulets);
      float contact=min(length(q-vec2(.011,.5)),length(q-vec2(.982,.5)));
      printShade*=.67+.33*smoothstep(.095,.362,contact);
      uv=vec2(.5,.5)+clamp(q,.009,.991)*vec2(.5,93./1024.);
    }else{
      bool blue=p0.x>0.;
      float right=step(0.,g.x);
      vec2 q=vec2((p0.z-(blue?25.67:27.5))*(1.-2.*right)/.54,((blue?-3.985:-4.525)-p0.y)/.25)+.5;
      uv=(clamp(q,.005,.995)+vec2(right,blue?1.:0.))*vec2(.5,.25);
      rim=smoothstep(.434,.494,max(abs(q.x-.5),abs(q.y-.5)));
    }
    metal=.361;rough=.412;
 }else{
    bool big=p0.x>12.;
    float z=big?(p0.z>21.772?22.755:20.789):25.682-.32*clamp(floor((25.682-p0.z)/.32+.5),0.,2.);
    vec2 q=vec2(z-p0.z,(big?-3.803:-3.981)-p0.y)/(big?.24:.204)+.5;
    uv=vec2(0.,.5)+clamp(q,.005,.995)*.5;
    rim=smoothstep(.421,.5,length(q-.5));
    float id=big?3.+step(p0.z,21.772):clamp(floor((25.682-p0.z)/.32+.5),0.,2.);
    vec2 arm=q-.5-vec2(.005,.013);
    float angle=gaugeAngle(id,big);
    float along=dot(arm,vec2(sin(angle),-cos(angle)));
    float across=dot(arm,vec2(cos(angle),sin(angle)));
    float shadeNeedle=(1.-smoothstep(.002,.027+fwidth(q.x)*.5,abs(across)))*step(-.054,along)*(1.-smoothstep(.38,.419,along));
    float grime=smoothstep(.586,.882,.74*guide.b+.263*fine.g+.122*stains.g);
    float depth=1.-smoothstep(.401,.496,length(q-.5+vec2(.006,-.017)));
    printShade=(1.-.623*shadeNeedle)*(.838+.164*depth)*(1.-.173*grime);
    printShade*=.842+.174*depth-.132*pow(sat((q.y-.71)*3.43),1.7)*grime;
    metal=.055;rough=.65;
 }
 vec3 lacquer=texture2D(skin,uv).rgb;
 float chip=smoothstep(.511,.813,.369*fine.g+.256*guide.b+.38*rivulets);
 albedo=mix(lacquer*vec3(.802,.839,.844),vec3(.171,.104,.059),rim*(.15+.71*chip));
 albedo*=printShade*(.853+.163*fine.r+.123*mask.g);
 micro=vec2(.021)*(fine.rg-.5);uv0=uv;wetness=.391;
`,Ds=`
 // Deflect according to the inlet pressure, then bleed down on loss of power.
 bool pump=p.x>12.;
 float j=pump?3.+step(p.z,21.772):clamp(floor((25.682-p.z)/.32+.5),0.,2.);
 float z=pump?(p.z>21.772?22.755:20.789):25.682-.32*j;
 vec2 center=vec2(pump?-3.803:-3.981,z);
 float a=gaugeAngle(j,pump);
 float r=sin(a),c=cos(a);
 mat2 m=mat2(c,-r,r,c);p.yz=center+m*(p.yz-center);n.yz=m*n.yz;
`;var Ss=`
#ifdef BLUE_PAINT
    bool panel=origin.x>10.32&&origin.x<10.516;
    float z=origin.z-(panel?25.345:origin.x>0.?25.67:27.5);
    float height=origin.y+(origin.x>0.?5.62:6.16);
    float signY=panel?1.4525:1.635;
    float xloc=panel?z-.017:z;
    // Different paint batches on the river hatch and on the bulkhead.
    vec2 uv=vec2(-z,height);
    vec2 seed=panel?vec2(.734,-.29):origin.x>0.?vec2(.307,1.29):vec2(1.38,.07);
    vec2 wallUV=uv*vec2(.752,.789)+seed;
    vec2 secondary=mat2(.80,-.60,.60,.80)*uv*1.704+seed;
    vec3 matA=texture2D(skin,wallUV).rgb;
    vec3 matB=texture2D(relief,wallUV).rgb;
    vec3 microA=texture2D(detail,secondary).rgb;
    vec3 microB=texture2D(nDetail,secondary).rgb;
    vec3 scrape=texture2D(weather,uv*vec2(13.189,.892)+guide.g*.004).rgb;
    vec3 pore=texture2D(mist,uv*5.782).rgb;
    // Corrosion starts at damaged plating, bolt holes and the rolled edges.
    vec2 bolts=panel?vec2(abs(z-.002)-.439,abs(fract((height-1.454)/.498+.5)-.5)*.498):
                    vec2(abs(z)-.664,abs(fract((height-1.109)/1.021+.5)-.5)*1.021);
    vec2 inset=panel?vec2(.484-abs(z),.533-abs(height-1.46)):vec2(.687-abs(z),1.044-abs(height-1.128));
    float rim=1.-smoothstep(.001,.031+.022*guide.r,min(abs(inset.x),abs(inset.y)));
    float edge=1.-smoothstep(.0,.006,min(abs(inset.x),abs(inset.y)));
    float skirting=1.-smoothstep(.028,.319,height-.284*(guide.g-.52));
    float handle=panel?0.:exp(-sq((z-.552)*6.7)-sq((height-1.066)*3.5));
    float nearBolt=1.-smoothstep(.009,.034,length(bolts));
    float concentric=.0;
    float localShadow=1.;
    float id=clamp(floor((25.682-origin.z)/.32+.5),.0,2.);
    float localZ=origin.z-(25.682-.32*id);
    float face=height-1.639;
    float button=height-1.324;
    vec2 printBox=abs(vec2(xloc,height-signY))-(panel?vec2(.461,.0375):vec2(.270,.125));
    float plaque=length(max(vec2(.0),printBox));
    float drainage=(1.-smoothstep(.003,.031,abs(bolts.x)))*smoothstep(.1,.593,stains.r);
    if(panel){
       float df=length(vec2(localZ,face))-.116,ds=length(vec2(localZ,button))-.052;
       concentric=1.-smoothstep(.0015,.019+.005*scrape.r,min(abs(df),abs(ds)));
       // Soft penumbra from the instrument drums under the fluorescent strip.
       float dc=length(vec2(localZ-.004,face+.028))-.116;
       float dl=length(vec2(localZ+.002,button+.017))-.053;
       float flange=1.-smoothstep(-.013,.024,min(dc,dl));
       localShadow*=1.-.492*(1.-smoothstep(.0003,.021,min(df,ds)));
       localShadow*=1.-.47*flange;
       drainage+=.804*(1.-smoothstep(.008,.038,abs(abs(localZ)-.081)))*(1.-smoothstep(-.353,.035,face));
       drainage+=.479*(1.-smoothstep(.003,.033,abs(localZ)))*(1.-smoothstep(-.326,.091,button));
       float vent=abs(fract((height-1.0305)/.037+.5)-.5)*.037;
       float louvre=(1.-smoothstep(.007,.015,vent))*step(.994,height)*step(height,1.124)*(1.-smoothstep(.099,.113,abs(localZ)));
       localShadow*=1.-.363*louvre;
    }else{
       float rib=abs(abs(z)-.687)-.034;
       float tie=min(abs(height-1.088),min(abs(height-.094),abs(height-2.181)))-.033;
       float joint=abs(min(rib,tie));
       localShadow*=.634+.366*smoothstep(.002,.019,joint);
       concentric=1.-smoothstep(.002,.01,joint);
    }
    localShadow*=.54+.46*smoothstep(.0,.012,plaque);
    localShadow*=1.-.31*nearBolt;
    float drops=smoothstep(.422,.76,.489*stains.g+.246*scrape.g+.151*rivulets+.204*guide.r);
    float runs=sat(drainage*(.374+.746*drops));
    float pock=smoothstep(.04,.162,matA.r-matA.g);
    float scuff=smoothstep(.059,.123,microA.r-microA.g);
    float raw=.536*pock+.184*scuff+.161*guide.r+.181*fine.b+.154*mask.r+.167*scrape.g+.22*stains.g-.151;
    float rag=raw+.133*rim+.143*concentric+.123*nearBolt+.135*skirting+.128*runs+.089*handle;
    float aa=min(.066,.417*fwidth(rag));
    float chips0=smoothstep(.695-aa,.744+aa,rag);
    float burr=smoothstep(.652-aa,.702+aa,rag)*(1.-smoothstep(.704-aa,.764+aa,rag));
    float gouge=smoothstep(.572,.683,.374*pore.b+.182*fine.r+.446*scrape.r)*(.375*handle+.216*concentric+.87*edge);
    float patina=smoothstep(.535,.751,rag);
    // A very narrow exposed metal rim catches glancing light. Dark ferrous
    // pits have a different normal and roughness from intact stove enamel.
    vec3 paint=mix(vec3(.027,.085,.109),vec3(.057,.182,.219),sat(.374*mask.r+.513*stains.r+.222*guide.g));
    vec3 grain=mix(vec3(.737),vec3(1.218),sat(.359*scrape.r+.231*guide.r+.343*fine.r+.153*pore.b));
    paint*=grain*(1.-.274*drops-.183*runs);
    vec3 rustColor=mix(vec3(.072,.037,.022),vec3(.258,.123,.057),smoothstep(.258,.757,.524*fine.g+.277*pore.r+.227*guide.b+.19*microA.r));
    rustColor*=.511+.373*scuff+.492*matA.r+.39*scrape.g;
    vec3 abrasion=mix(vec3(.089,.065,.04),vec3(.572,.417,.279),smoothstep(.381,.68,.532*scrape.g+.417*pore.g+.173*stains.b));
    albedo=mix(paint,paint*vec3(.538,.414,.372),patina*.775);
    albedo=mix(albedo,rustColor,chips0);
    albedo=mix(albedo,abrasion,sat(.55*burr+.49*gouge));
    albedo+=vec3(.055,.025,.007)*runs;
    ao*=localShadow;
    micro=((matB.xy-.5)*1.747+.286*(pore.xy-.5))*(.27+.684*patina);
    micro+=(microB.xy-.5)*(.836+.696*chips0)+.142*(scrape.xy-.5);
    micro+=(.146+.53*burr)*(guide.rg-.5);
    uv0=wallUV;
    metal=.237+.103*stains.r+.48*burr+.263*gouge-.179*chips0;
    rough=.406+.137*pore.g+.26*chips0-.147*burr-.083*drops;
    wetness=.284+.557*drops+.145*runs;
#endif
`,Fs=`
    #ifdef METER_GLASS
    {
    bool big=P.x>12.;
    float z=big?(P.z>21.772?22.755:20.789):25.682-.32*clamp(floor((25.682-P.z)/.32+.5),0.,2.);
    vec2 disk=(P.zy-vec2(z,big?-3.803:-3.981))/(big?.12:.102);
    float l=length(disk);
    vec3 normal=normalize(vec3(1.,.139*disk.y,.139*disk.x));
    vec3 R=reflect(-V,normalize(normal+vec3(.0,(fine.r-.5)*.022,(fine.b-.5)*.021)));
    float grazing=pow(1.-sat(dot(normal,V)),3.54);
    float behind=smoothstep(.04,.272,R.x);
    vec2 window=P.zy+R.zy*((14.749-P.x)/max(.02,R.x));
    float pane=smoothstep(19.616,19.75,window.x)*(1.-smoothstep(23.79,23.908,window.x))
        *smoothstep(-4.45,-4.337,window.y)*(1.-smoothstep(-2.827,-2.621,window.y))*behind;
    vec2 rib=abs(fract((window-vec2(19.630,-4.457))/vec2(.839,.904)+.5)-.5);
    pane*=.316+.684*smoothstep(.016,.077,min(rib.x,rib.y));
    float sunWall=.163+.842*smoothstep(-.058,.346,R.y+.16*(guide.g-.5));
    vec3 key=vec3(12.68,-2.653,P.z>24.?27.24:21.539);
    float quartz=lampRef(P,R,key,146.);
    vec2 line=R.zy-vec2(.0,.127);
    float inner=(.63+.37*smoothstep(-.175,.04,R.y))*(1.-smoothstep(.026,.14,abs(line.y)));
    float glint=smoothstep(.24,.869,inner)*(1.-smoothstep(.04,.783,abs(line.x+.167)));
    float beamSpot=sat(localBeam(P));
    float circle=beamSpot*pow(sat(dot(normalize(lamp-P),R)),177.);
    vec3 dust=texture2D(mist,disk*.87+z).rgb;
    float smudge=smoothstep(.609,.82,.421*fine.r+.323*guide.b+.16*stains.r+.275*dust.b);
    float grime=smoothstep(.607,.927,l+.038*dust.g)*smoothstep(.55,.779,.43*guide.r+.337*dust.b+.289*stains.b);
    float abrasion=smoothstep(.901,.977,texture2D(weather,disk*vec2(.83,.017)+.02*dust.r).r);
    vec3 sky=mix(vec3(.027,.038,.047),vec3(.424,.477,.5),sunWall*.627);
    vec3 local=vec3(.37,.412,.455)*(1.-.667*storm)*pane;
    local+=vec3(.446,.414,.327)*glint*(.627+.346*powerBus);
    local+=vec3(.846,.757,.591)*quartz*powerBus+vec3(.376,.411,.446)*circle;
    local+=vec3(.164,.149,.113)*(smudge+abrasion);
    float condition=.066+.132*smudge+.535*grazing+.232*glint+.533*quartz+.279*circle+.233*pane+.389*grime+.141*abrasion;
    gl_FragColor=vec4(mix(sky+local,vec3(.104,.069,.047),grime*.73),min(.744,condition));
    return;
    }
    #endif
`,Rs=`
 if((kind>4.5&&kind<6.5)&&P.x>10.448&&P.x<13.59&&P.y> -4.41&&P.y< -3.622&&P.z<25.835&&P.z>20.487){
   bool casing=P.x>13.27;
   float z=casing?(P.z>21.772?22.755:20.789):25.682-.32*clamp(floor((25.682-P.z)/.32+.5),0.,2.);
   float f=casing?.12:.102;
   float off=casing?13.532:10.503;
   vec2 disk=(P.zy-vec2(z,casing?-3.803:-3.981))/f;
   float radius=length(disk),x=(P.x-off)/f;
   bool jewel=!casing&&abs(P.y+4.296)<.065&&abs(disk.x)<.6&&abs(x+.329)<.274;
   if((radius>.81&&radius<1.171&&abs(x+.385)<.604)||jewel){
     vec3 polish=texture2D(mist,vec2(P.z*11.318+P.x*6.72,P.y*10.81-P.x*8.09)).rgb;
     vec3 pick=texture2D(weather,vec2(P.z*14.79-P.x*7.65,P.y*15.636-P.x*11.943)).rgb;
     float lathe=pow(.5+.5*sin(290.*radius+pick.b),2.)*(1.-smoothstep(.003,.017,fwidth(radius)));
     float oxide0=smoothstep(.489,.682,.33*pick.r+.43*fine.r+.331*polish.g+.121*stains.r);
     float edge=smoothstep(.908,1.017,radius)*(1.-smoothstep(1.103,1.159,radius));
     vec3 tarnish=mix(vec3(.283,.215,.146),vec3(.113,.056,.028),oxide0);
     tarnish*=.571+.237*lathe+.416*pick.b;
     tintMeter=jewel?.863:.81*edge;
     albedo=mix(albedo*.713,tarnish,jewel?.734:.913);
     metal=.876-.414*oxide0;
     rough=.266+.323*oxide0+.06*pick.b;
     micro*=.57;
     micro+=(polish.gr-.5)*(.038+.161*oxide0);
   }
 }
`,Ns=`
 if(tintMeter>0.){
    float e=R.y+.06*guide.r;
    float warm=smoothstep(-.067,.31,e)*(1.-smoothstep(.563,.966,e));
    float slot=pow(1.-smoothstep(.02,.214,abs(e-.248)),2.);
    vec3 key6=vec3(1.,.812,.584)*powerBus;
    float lensLight=lampRef(P,R,vec3(12.68,-2.65,P.z>24.?27.24:21.539),108.);
    float polish=1.-smoothstep(.213,.621,rough);
    col*=.671+.073*warm;
    col+=(key6*(1.208*lensLight+.136*warm+.238*slot)+vec3(.146,.173,.186)*pow(.5+.5*n.y,3.1))*tintMeter*(.487+.694*polish);
 }
 if(kind>10.5&&kind<11.5&&origin.x>10.47&&origin.x<10.53&&P.y< -4.253&&P.y> -4.35){
   float z=25.682-.32*clamp(floor((25.682-P.z)/.32+.5),0.,2.);
   vec2 disc=(P.zy-vec2(z,-4.296))/.039;
   float rad=length(disc);
   vec3 n0=normalize(vec3(1.,.94*disc.y,.94*disc.x));
   vec3 r=reflect(-V,n0);
   float live=smoothstep(.51,.962,powerBus)*(1.-smoothstep(8.59,10.71,seconds5));
   float flutes=sin(rad*94.)*(1.-smoothstep(.021,.057,fwidth(rad)));
   float back=pow(1.-sat(rad*1.06),.71);
   float grit=smoothstep(.036,.772,.49*fine.g+.328*guide.b+.212*stains.r);
   float spill=smoothstep(-.22,.665,n0.y);
   float fresnel=pow(1.-sat(dot(n0,V)),3.);
   vec3 jewel=mix(vec3(.124,.04,.016),vec3(.598,.182,.031),back+.046*grit);
   vec3 alert=vec3(.895,.336,.045)*(.267+.734*back+.094*flutes)*max(0.,n.x);
   alert+=vec3(.38,.178,.03)*(.31+.228*spill)*(.84+.16*grit);
   float catch6=pow(sat(dot(r,normalize(vec3(12.68,-2.653,27.24)-P))),41.);
   float point6=pow(sat(dot(r,normalize(lamp-P))),74.)*light;
   col=col*.215+jewel*(.374+.361*powerBus)*(.784+.186*grit);
   col+=alert*(live*(.883+.043*sin(clock*5.39+origin.z*31.))+flash*.147);
   col+=vec3(.864,.693,.467)*(.662*catch6*powerBus+.32*point6+.231*fresnel+.069*spill);
 }
`;import*as Ao from"./lib/three.module.min.js";function Gs(e){let t=[],o=[],a=[],l=[],r=[],i=5965,m=()=>(i=Math.imul(i,1664525)+1013904223>>>0)/4294967296;for(let[c,p,s]of[[16.78,-6.7,1],[11.948,-5.431,.83],[8.56,-4.891,.845]]){let x=Z?393:740;for(let g=0;g<x;g++){let v=17.741+m()*6.198,w=g%6===0,d=v*4.1+c*.67,h=.638+.193*Math.cos(d)+.218*m(),A=s*h,b=(1.364+1.812*m())*A,z=(m()-.5)*3.84*A,Q=(m()*2.163+.54)*A,y=w?.095+.226*m():.004+.023*m(),u=m(),C=[v,p-.029+m()*.082,c-.091+m()*.183],E=t.length/3;for(let[P,L]of[[-1,-1],[1,-1],[1,1],[-1,1]])t.push(...C),a.push(y,u,w?1:0),l.push(z,b,Q),r.push(P,L);o.push(E,E+1,E+2,E,E+2,E+3)}}let B=new Ao.BufferGeometry;for(let[c,p,s]of[["position",t,3],["jump",a,3],["velocity",l,3],["uv",r,2]])B.setAttribute(c,new Ao.Float32BufferAttribute(p,s));B.setIndex(o),B.computeBoundingSphere(),B.boundingSphere.radius+=2;let n=se({transparent:!0,depthWrite:!1,uniforms:e,vertexShader:`
  uniform float clock,seconds5,day,flash,storm;
  attribute vec3 jump,velocity;
  varying vec2 U;
  varying vec4 C;
  void main(){
    float rate=1.+.091*seconds5/(1.+seconds5);
    float life=velocity.y*.20387;
    float t=fract((clock+.113*seconds5)/life+jump.y);
    float dt=life*t;
    vec3 p=position+velocity*dt;
    p.y-=4.905*dt*dt;
    p.x-=dt*dt*storm*.67;
    float a=sin(t*3.141593);
    vec4 mv=viewMatrix*vec4(p,1.);
    mv.xy+=uv*vec2(1.,mix(1.43,.719,jump.z))*jump.x*(.686+.649*a);
    float shade=mix(.825,1.,step(position.z,13.73));
    vec3 hi=mix(vec3(.171,.226,.272),vec3(.859,.92,.925),day);
    C=vec4(hi*shade+flash*.783,a*mix(.816,.231,jump.z));
    U=uv;
    gl_Position=projectionMatrix*mv;
  }`,fragmentShader:`
   varying vec2 U;
   varying vec4 C;
   void main(){
     float w=clamp(1.-dot(U,U),0.,1.);
     gl_FragColor=vec4(C.rgb,w*w*C.a);
   }
  `}),f=new Ao.Mesh(B,n);return f.renderOrder=4,f.name="R_Spray",f}import*as zt from"./lib/three.module.min.js";function Mi(){let e=document.createElement("canvas");e.width=e.height=1024;let t=e.getContext("2d",{alpha:!1}),o=34129,a=()=>(o=Math.imul(o,1664525)+1013904223>>>0)/4294967296;for(let r=0;r<4;r++){let m=function(f,c,p,s,x){t.lineWidth=s,t.strokeStyle=x,t.beginPath(),t.moveTo(f*Math.sin(p),-f*Math.cos(p)),t.lineTo(c*Math.sin(p),-c*Math.cos(p)),t.stroke()},B=function(f,c,p,s,x="#261e1d",g="Arial"){t.fillStyle=x,t.font="bold "+s+"px "+g,t.textAlign="center",t.textBaseline="middle",t.fillText(f,c,p)};t.setTransform(1,0,0,1,r%2*512+256,(r>>1)*512+256);let i=t.createRadialGradient(-29,41,7,4,0,252);i.addColorStop(0,"#f0e7c5"),i.addColorStop(.76,"#d3c6a7"),i.addColorStop(1,"#80735f"),t.fillStyle=i,t.fillRect(-256,-256,512,512);let n=[2,5,20,10][r];for(let f=0;f<=50;f++){let c=-2.11+f*.0844,p=f>42?"#9b311a":"#211d1b";m(221,f%5===0?187:204,c,f%5===0?5:2,p),f%10===0&&B(f*n/10,159*Math.sin(c),-159*Math.cos(c),29,p)}t.lineWidth=3,t.beginPath(),t.arc(0,0,222,-3.681,.539),t.strokeStyle="#332926",t.stroke(),B(["A","bar","kPa","V"][r],0,-67,45),B(["COIL","INTAKE","STATIC","BUS"][r],0,86,27),B("NF   7\u2013"+(41+r),0,132,21,"#514438","Georgia"),B("RELAY",0,169,17,"#8c3a21","Georgia");for(let f of[-114,114])t.fillStyle="#55473b",t.beginPath(),t.arc(f,122,7,0,Math.PI*2),t.fill(),t.fillStyle="#e4cda1",t.fillRect(f-5,121,10,2);for(let f=0;f<7400;f++)t.fillStyle=f%3?"rgba(60,29,9,.115)":"rgba(255,250,202,.106)",t.fillRect(a()*512-256,a()*512-256,a()*3.6,a()*4.83)}let l=new zt.CanvasTexture(e);return l.flipY=!1,l.anisotropy=4,l}var ki=`
attribute float purpose;
attribute vec3 reflectance;
varying vec3 N,P,albedo;
varying vec2 uvT;
varying float id;
void main(){
 P=position;N=normal;albedo=reflectance;uvT=uv;id=purpose;
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`,zi=`
varying vec3 N,P,albedo;
varying vec2 uvT;
varying float id;
uniform sampler2D sheet,mist;
uniform float clock,beam,seconds5,flash,storm,day;
uniform vec2 circuit;
uniform vec3 lamp,dir;
void main(){
 vec3 n=normalize(N),v=normalize(cameraPosition-P);
 if(dot(n,v)<0.)n=-n;
 vec3 r=reflect(-v,n);
 vec3 dust=texture2D(mist,vec2(P.z+.72*P.x,P.y-.21*P.z)*4.8).rgb;
 float driver=P.x>0.?circuit.y:.19+.81*circuit.x;
 vec3 ray=P-lamp;
 float led=beam*smoothstep(.799,.979,dot(normalize(ray),dir))/(.8+.078*dot(ray,ray));
 vec3 env=mix(vec3(.143,.192,.22),vec3(.524,.599,.643),day)*(.61+.35*max(.0,n.y));
 if(P.x<0.)env*=.76;
 vec3 lighting=env+vec3(1.,.8,.54)*(.23+.52*driver)+led*vec3(1.09,1.021,.93)+.41*flash;
 vec3 base=albedo*(.587+.691*dust.b+.11*dust.r);
 vec3 specular=vec3(.071,.079,.073)*(.47+.53*day)*(.263+.78*max(0.,r.y));
 float fre=pow(1.-max(0.,dot(n,v)),3.);
 specular+=pow(max(0.,dot(r,normalize(vec3(.28,.899,.296)))),19.)*vec3(.39,.34,.261);
 specular+=.218*pow(max(.0,dot(r,-normalize(ray))),26.)*led;
 if(id>.5&&id<1.5){
   // Pressed amber glass with a fluted sidewall and ribbed bull's eye.
   float rad=length(uvT);
   float rib=.72+.28*cos(42.*rad);
   float ring=smoothstep(.713,.998,rad);
   float guard=smoothstep(.003,.079,abs(uvT.y-.017));
   float power=driver*(.48+.51*guard)*(.6+.4*rib);
   base=vec3(.442,.201,.061)*(.28+.46*dust.g+.46*power);
   specular+=power*mix(vec3(1.19,.822,.338),vec3(.681,.235,.066),ring);
   specular+=vec3(.357,.311,.27)*pow(smoothstep(.783,.991,dot(normalize(vec3(uvT,.92)),normalize(vec3(-.421,.496,1.)))),4.);
 }else if(id>2.5){
   float k=floor(id-2.5);
   vec2 uv=(vec2(mod(k,2.),floor(k*.5))+vec2(.5)+vec2(uvT.x,-uvT.y)*.464)*.5;
   base=texture2D(sheet,uv).rgb;
   lighting=lighting*.61+vec3(.157,.107,.052)*driver;
   float travel=.184+.135*k;
   float omega=clock*(1.696+k*.257)+k*4.5;
   float drop=.74+.26*cos(omega*2.74);
   float angle=-1.609+4.068*(travel+.012*cos(omega)+.007*sin(omega*3.17)+.156*storm*drop-.157*(1.-driver));
   vec2 move=vec2(sin(angle),cos(angle));
   float along=dot(uvT,move),dist=length(uvT);
   float arm=abs(dot(uvT,vec2(move.y,-move.x)));
   float aa=min(.046,max(.011,fwidth(arm)));
   float line=(1.-smoothstep(.011,.011+aa,arm))*step(-.228,along)*step(along,.882);
   base=mix(base,vec3(.337,.083,.043),line);
   base=mix(base,vec3(.087,.082,.069),1.-smoothstep(.061,.081,dist));
   base*=1.-.526*smoothstep(.831,1.,dist);
   specular*=.147;specular+=vec3(.213,.24,.263)*pow(max(0.,dot(normalize(vec3(uvT.xy,.76)),normalize(vec3(-.424,.59,1.)))),22.);
 }
 vec3 c=base*lighting+specular*(.498+.68*fre);
 c=min(c,vec3(.79))+.21*(1.-exp(-max(c-.79,vec3(.0))*4.76));
 float d=length(cameraPosition-P);
 gl_FragColor=vec4(mix(vec3(.158,.19,.219),c,exp(-d*(.004+.013*storm))),1.);
}`;function Us(e,t){let o=se({uniforms:{...t,sheet:{value:Mi()}},vertexShader:ki,fragmentShader:zi,side:zt.DoubleSide}),a=[.087,.084,.065],l=[.097,.148,.124],r=[.229,.143,.079],i=[.387,.246,.124],m=[],B=[],n=[],f=[],c=[],p=[];function s(h,A,b,z,Q,y,u,C){return m.push(h,A,b),B.push(...z),n.push(u,C),f.push(Q),c.push(...y),m.length/3-1}function x(h,A,b,z,Q,y,u,C,E=0,P=28,L=0,k=2*Math.PI){let I;for(let T=0;T<=P;T++){let S=L+(k-L)*T/P,D=Math.sin(S),M=Math.cos(S),F=Math.hypot(Q-z,y-u)||1,R=[(y-u)/F,M*(Q-z)/F,-D*(Q-z)/F],U=s(h+z,A+M*y,-b-D*y,R,E,C,D*y/Math.max(u,y),M*y/Math.max(u,y));s(h+Q,A+M*u,-b-D*u,R,E,C,D*u/Math.max(u,y),M*u/Math.max(u,y)),T&&p.push(I,U,I+1,U,I+1,U+1),I=U}}function g(h,A,b,z,Q,y,u){for(let C=0;C<3;C++)for(let E of[-1,1]){let P=[0,0,0];P[C]=E;let L=[h,A,-b],k=[z,Q,y],I=m.length/3;for(let T=0;T<4;T++){let S=L.slice();S[C]+=E*k[C]/2;for(let D=0;D<2;D++){let M=(C+1+D)%3;S[M]+=k[M]*((T>>D&1)-.5)}s(...S,P,0,u,0,0)}p.push(I,I+1,I+2,I+1,I+3,I+2)}}function v(h,A){let b=new zt.BufferGeometry;for(let[Q,y,u]of[["position",m,3],["normal",B,3],["uv",n,2],["purpose",f,1],["reflectance",c,3]])b.setAttribute(Q,new zt.Float32BufferAttribute(y,u)),y.length=0;b.setIndex(p.slice()),p.length=0;let z=new zt.Mesh(b,o);return z.name=A,h.add(z),z}for(let h of[4,11,16,23,30]){let A=7.38+.213*h-.183241/Math.hypot(.213,.257),b=43.41-.257*h-.213*.713/Math.hypot(.213,.257),z=-5.761-.188*(Math.min(16,h)+Math.max(0,h-19))+.53;g(A+.025,z-.058,b+.031,.084,.137,.072,l),g(A+.058,z-.078,b+.044,.121,.038,.069,a),x(A,z,b,.048,.089,.091,.091,l),x(A,z,b,.089,.096,.091,.084,r),x(A,z,b,.096,.096,.084,.065,l),x(A,z,b,.096,.103,.065,.058,a),x(A,z,b,.103,.11,.058,0,i,1,32),x(A,z,b,.082,.159,.091,.098,l,0,22,-1.357,1.357),x(A,z,b,.159,.161,.098,.091,r,0,22,-1.357,1.357),g(A+.116,z,b,.008,.007,.149,a);for(let Q of[-1,1])g(A+.112,z,b+Q*.046,.007,.128,.006,a),g(A+.105,z-.008,b+Q*.075,.019,.031,.016,r),x(A,z-.008,b+Q*.075,.114,.119,.007,0,i,0,7)}let w=v(e.terrace,"Guide lights");for(let h=0;h<2;h++)for(let A=0;A<2;A++){let z=114+(h-.5)*1.118,Q=-2.451+1.378+.295*A;if(x(-19.579,Q,z,.103,.158,.084,.084,a,0,36),x(-19.579,Q,z,.158,.165,.084,.079,r,0,36),x(-19.579,Q,z,.165,.165,.079,.071,i,0,40),x(-19.579,Q,z,.165,.161,.071,.068,a,0,36),x(-19.579,Q,z,.161,.166,.068,0,l,3+2*h+A,48),!A)for(let y of[-1,1]){let u=Q-.041,C=z+y*.127;x(-19.579,u,C,.089,.107,.031,.031,a),x(-19.579,u,C,.107,.111,.031,.028,r),x(-19.579,u,C,.111,.112,.028,.022,i),x(-19.579,u,C,.112,.118,.022,0,l,h===0&&y===-1?1:0),h===0&&y===-1||g(-19.579+.12,u,C,.004,.024,.004,r)}for(let y of[-1,1])for(let u of[-1,1]){let C=Q+.106*u,E=z+.196*y;x(-19.579,C,E,.068,.074,.009,.009,a,0,7),x(-19.579,C,E,.074,.075,.009,0,r,0,7)}}let d=v(e.refuge,"Relay meters");return h=>{w.visible=Math.abs(h.z+39.05)<20&&Math.abs(h.x-11)<19,d.visible=h.x<-12.24&&h.z<-110}}import*as eo from"./lib/three.module.min.js";var Pi=Oe+`
attribute vec2 bakeUV;
attribute vec3 bounceRGB;
uniform float clock,day,storm,flash,seconds5,beam;
uniform vec3 solar,lamp,dir;
${pt}
varying vec2 uv0;
varying vec3 lit,glints;
varying float fog;
void main(){
 vec3 p=position,n=normalize(normal);
 vec3 f=fieldWind(p.xz,clock,seconds5);
 float u=bakeUV.x,h=bakeUV.y;
 float flutter=sin(4.12*clock+p.x*5.78+p.z*2.512)+.42*cos(p.z*6.57+p.y*5.43+clock*7.32);
 float weight=u*u*(.331+.24*f.z);
 p.xz+=weight*f.xy+.013*u*vec2(flutter,.81*flutter);
 p.y+=u*flutter*(.012+.026*f.z)-weight*.247*length(f.xy);
 vec3 V=cameraPosition-p;
 float d=length(V);
 V/=max(d,.015);
 float edge=smoothstep(.36,.95,abs(dot(n,V)));
 float tilt=.58+.411*abs(n.y);
 float sun=abs(dot(n,solar));
 float exposure=.76+.24*smoothstep(-5.2,-2.34,p.y);
 vec3 sky=mix(vec3(.58,.712,.807),vec3(.136,.188,.241),storm);
 float shelter=smoothstep(12.87,14.55,p.z)*(1.-smoothstep(17.69,18.85,p.z))*(1.-smoothstep(-3.31,-1.69,p.y));
 float opening=1.-.725*shelter;
 lit=(sky*tilt*exposure+day*sun*vec3(.634,.509,.339)*(.34+h*.567)+.72*flash)*opening;
 vec3 delta=p-lamp;
 float light=filteredTorch(p);
 lit+=vec3(.861,.816,.742)*light;
 lit*=bounceRGB*(.831+.443*h);
 glints=vec3(.17,.213,.219)*(.35+.65*h)*(.068+.24*(1.-edge))*opening*(.183+day+.35*light);
 glints+=vec3(.124,.142,.112)*day*pow(max(0.,dot(solar,reflect(-V,n))),22.)*opening;
 fog=1.-exp(-max(0.,d-1.35)*mix(.0062,.032,storm));
 uv0=uv;
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}
`,qs=`
uniform sampler2D leaf;
uniform float day,flash;
varying vec2 uv0;
varying vec3 lit,glints;
varying float fog;
void main(){
 vec4 tex=texture2D(leaf,uv0);
 float coverage=smoothstep(.135,.584,tex.a);
 if(coverage<.141)discard;
 vec3 dye=tex.rgb;
 vec3 hue=mix(dye,vec3(dot(dye,vec3(.23,.69,.08))),.203);
 vec3 leafCol=hue*lit*1.61+glints;
 vec3 air=mix(vec3(.093,.127,.157),vec3(.433,.512,.547),day)+.32*flash;
 gl_FragColor=vec4(mix(leafCol,air,fog),coverage);
}
`;function Hs(e,t,o){let a=new eo.Group;for(let l of e.meta.groups){let[r]=l,i=fo(e,l),m=r==="snag",B=se({uniforms:{...o,leaf:{value:t[m?"bark":r]}},vertexShader:Pi,fragmentShader:m?qs.replace("hue*lit*1.61+glints","hue*lit*1.184+glints*.39"):qs,side:m?eo.FrontSide:eo.DoubleSide,alphaToCoverage:!m}),n=new eo.Mesh(i,B);n.name="R_"+r,i.computeBoundingSphere(),i.boundingSphere.radius+=.71,a.add(_e(n,.81,[2,0],18))}return a}import*as to from"./lib/three.module.min.js";var Vs=[[22.657,-3.341,21.4,.149,-.8012,.4894,-.3442],[22.454,-3.51,21.57,.51,.1927,.9559,.2216],[22.474,-3.002,21.716,.306,-.2594,.9529,.1571],[22.929,-2.901,21.601,.528,-.0719,.8857,.4587],[23.131,-2.994,21.84,.534,.0905,.9307,.3545],[23.09,-2.682,21.959,.243,-.7326,.6716,.1111],[22.737,-3.013,21.929,.407,.2126,.9401,.2664],[23.378,-1.535,21.138,.245,-.7674,.4777,-.4278],[23.313,-1.391,21.594,.212,-.6852,.6498,-.3289],[23.578,-1.599,20.855,.177,-.6361,.4362,-.6365],[23.241,-1.968,21.386,.088,-.894,.342,-.2894],[23.43,-1.257,22.566,.338,-.1148,.9888,-.0955],[23.815,-1.185,23.457,.243,-.299,.954,.0226],[23.249,-1.329,22.19,.222,-.5221,.8199,-.2351],[23.543,-2.379,22.782,.097,-.8396,.4121,.3539],[22.472,-3.958,22.571,.236,-.7284,.5388,.4233],[22.543,-3.753,22.315,.399,-.2241,.8953,.385],[22.572,-3.438,22.383,.508,-.0749,.8849,.4598],[22.265,-4.168,22.417,.338,-.6046,.5713,.555],[22.781,-3.58,22.631,.407,-.6731,.7076,.2152],[23.14,-4.469,23.888,.254,.0569,.9889,.1369],[22.785,-4.613,23.586,.165,-.7939,.5266,-.304],[22.79,-4.893,23.369,.182,-.3452,.5535,-.7579],[22.827,-4.46,23.921,.373,-.6817,.7265,.0862],[22.755,-4.274,23.401,.342,-.4742,.7535,.4554],[23.274,-3.046,24.691,.226,-.3351,.4314,-.8376],[24.057,-1.191,23.8,.508,-.5044,.8312,.2339],[22.575,-4.178,24.958,.144,-.6999,.3606,-.6165],[22.542,-3.848,25.062,.162,-.6879,.5393,-.4858],[22.825,-4.618,24.458,.461,-.0251,.8189,.5734],[21.767,-5.8,25.436,.218,-.8691,.3879,-.3068],[21.839,-5.481,25.55,.216,-.6548,.6217,-.4299],[21.462,-6.012,25.475,.405,-.5853,.7669,-.2634],[22.344,-5.33,24.877,.194,-.4847,.5506,-.6797],[21.062,-5.45,27.405,.188,-.8647,.3593,-.351],[21.153,-5.084,27.537,.306,-.6229,.6936,-.3617],[21.274,-5.159,27.093,.326,-.6447,.6605,-.3849],[21.006,-5.102,27.826,.232,-.772,.4769,-.4202],[21.014,-4.516,29.712,.178,-.8452,.5343,.014],[21.023,-4.435,29.354,.168,-.763,.403,-.5054],[21.196,-4.357,29.956,.279,-.2023,.8961,-.395],[21.024,-2.917,12.027,.177,-.8163,.3529,-.4573],[21.332,-4.26,10.15,.186,-.8523,.4184,.3139],[22.974,-1.554,10.289,.501,-.1905,.9757,.1086],[22.787,-1.578,10.603,.572,-.0644,.9942,.0863],[22.746,-1.481,10.088,.292,.2064,.9746,.0872],[23.094,-1.638,10.968,.479,-.0075,.9998,.0209],[22.776,-1.63,11.034,.46,-.127,.9852,.1152],[22.286,-3.529,20.467,.129,-.8542,.5172,-.0533],[22.728,-3.898,20.045,.127,-.916,.3405,-.212],[22.834,-3.5,19.886,.167,-.8662,.4758,.1526],[22.747,-3.821,19.173,.205,-.9115,.4037,.0787],[22.927,-3.168,19.219,.162,-.9399,.341,.0186],[22.612,-4.117,19.127,.17,-.9115,.4037,.0787],[22.937,-3.315,19.681,.172,-.9183,.3838,.097],[22.912,-3.29,18.662,.115,-.866,.4093,.2872],[23.092,-2.946,19.509,.265,-.7283,.5977,.3352]];var Ks=[[18.097,-1.864,2.51,.823],[15.763,-1.27,2.843,.672],[13.652,-1.542,4.066,.771]],js=[[16.541,-2.821,2.954,0],[15.208,-1.776,3.732,0],[15.541,-1.079,3.399,2],[15.541,-1.731,3.732,1],[15.986,-1.093,2.843,2],[15.319,-1.252,2.399,0],[16.097,-2.055,3.621,2],[15.986,-1.812,3.288,0],[15.874,-1.788,3.621,1],[15.652,-1.092,3.177,2],[15.43,-1.188,2.954,0],[14.986,-2.142,2.732,0],[16.208,-1.206,2.621,2],[13.874,-1.208,4.621,2],[14.763,-2.526,4.954,0],[15.097,-2.38,5.288,0],[13.763,-1.547,4.954,0],[15.097,-1.684,4.51,2],[14.763,-2.663,5.399,1],[14.541,-2.775,5.288,0],[14.43,-2.02,4.732,2],[14.763,-1.792,4.621,2],[17.43,-2.026,2.843,2],[17.541,-1.632,2.288,1],[18.097,-1.777,2.843,2],[17.097,-2.113,2.843,2],[17.874,-1.483,1.843,0],[17.208,-.47,1.843,2],[18.319,-1.838,2.621,1],[18.208,-1.684,1.954,0],[17.541,-.381,1.843,2],[18.319,-1.851,2.843,2],[16.541,-2.635,5.843,2],[17.652,-3.603,5.399,1],[17.874,-3.952,5.399,0],[16.652,-2.485,5.177,0],[17.43,-3.453,5.399,0],[16.986,-3.085,4.954,0],[16.652,-2.409,5.51,2],[17.319,-4.018,6.066,0],[16.986,-2.647,5.288,2],[16.874,-2.58,5.51,2],[17.652,-3.9,5.954,0],[16.763,-3.328,6.066,1],[16.208,-2.608,5.954,2],[16.541,-2.789,4.954,0],[16.208,-2.645,5.732,0],[17.097,-3.295,5.732,0],[13.541,-1.318,4.399,1],[13.763,-1.481,3.843,0],[12.652,-1.433,3.621,0],[13.319,-1.726,3.51,0],[14.097,-1.211,4.51,2],[13.986,-1.561,3.732,1],[12.652,-1.234,4.066,0],[12.986,-.983,4.288,0],[12.763,-1.774,4.954,0],[15.763,-3.155,5.732,0],[15.319,-2.381,5.732,2],[15.541,-2.109,5.399,0],[15.541,-3.259,5.954,2],[16.097,-2.866,5.399,0],[14.541,-2.957,5.621,2],[15.763,-3.011,6.066,1],[14.874,-2.647,5.621,2],[13.208,-1.518,4.954,0],[12.874,-.973,4.621,2],[16.763,-.956,1.843,0],[16.097,-1.199,1.843,1],[15.541,-1.247,2.066,0],[15.874,-1.226,1.843,0],[15.43,-1.286,1.843,0],[16.319,-1.31,1.954,0],[16.763,-1.21,2.177,2],[16.208,-1.181,2.288,0],[18.874,-1.834,2.51,2],[18.541,-1.868,2.399,0],[19.541,-2.176,1.843,0],[17.986,-1.595,2.177,1],[18.541,-1.679,1.843,0],[19.541,-2.388,2.843,0],[19.208,-1.856,2.177,0],[19.652,-2.267,2.621,0],[18.319,-1.654,2.399,1],[13.652,-1.19,4.621,2],[14.986,-2.372,4.954,0]];var A1=[[25.874,-.628,34.177,1],[18.319,-4.944,9.399,0],[25.208,.305,7.954,1],[26.43,-1.125,24.399,1],[25.43,-1.562,27.843,1],[26.097,1.332,5.732,1],[29.986,-1.6,8.288,1],[25.986,-.612,34.399,0],[23.541,-1.571,4.066,1],[12.097,3.331,25.399,1],[10.763,.083,20.399,1],[28.986,-.816,3.843,1],[29.097,-1.285,2.843,1],[22.43,-2.421,5.288,1],[17.986,-4.322,31.066,1],[21.763,-4.912,6.288,1],[30.763,-1.583,32.177,1],[11.097,2.66,23.288,1],[26.43,1.025,6.177,1],[32.763,-.622,1.954,1],[25.763,-1.275,26.954,0],[28.986,-1.338,20.066,1],[26.541,-.277,12.288,1],[13.763,2.587,27.288,1],[29.986,-1.019,5.177,1],[18.541,-4.841,6.177,1],[19.097,-4.948,5.954,1],[24.43,-2.13,12.177,1],[27.763,-1.658,19.954,1],[27.541,-.627,27.732,1],[11.986,-1.362,12.732,1],[23.541,-1.757,4.288,1],[27.541,-4.314,10.399,1],[33.097,-4.308,12.843,1],[12.208,-1.268,12.954,1],[29.43,-1.276,3.066,1],[25.986,-.611,34.288,0],[32.652,-.112,6.843,1],[22.208,-1.769,11.954,1],[19.43,-4.767,5.843,1],[18.43,-6.061,21.51,1],[11.319,2.909,25.066,1],[27.097,-.373,30.843,1],[21.208,-4.985,6.288,1],[27.43,-1.73,22.954,1],[26.43,-.828,28.399,1],[31.763,-1.143,6.954,1],[28.652,-1.924,7.843,1],[23.763,-1.693,19.954,1],[30.652,-.133,24.843,1],[29.763,-.461,27.954,1],[28.986,-1.35,29.399,1],[24.763,-1.207,22.399,1],[10.43,2.255,28.066,1],[27.652,-1.711,6.843,1],[31.319,-.646,31.066,1],[30.43,-.811,5.621,1],[31.541,-.882,18.954,1],[28.319,-1.481,4.288,1],[26.874,-3.483,3.732,0],[23.541,-6.383,25.066,1],[26.541,-.805,28.621,1],[30.763,-.941,6.954,1],[30.763,-1.714,10.954,1],[27.763,.039,31.399,1],[24.541,-5.941,36.066,0],[30.874,-.428,20.399,1],[24.874,-.656,34.288,1],[29.763,-2.114,11.066,1],[25.208,-1.175,22.399,1],[24.652,-4.861,24.843,0],[20.541,-5.358,10.51,1],[29.319,-1.735,19.732,1],[12.763,2.402,28.288,1],[32.319,-1.853,24.732,0],[25.652,-1.348,3.843,1],[12.763,2.821,34.399,1],[21.763,-5.225,25.954,0],[27.208,-1.977,20.177,1],[22.652,-1.305,32.51,1],[24.986,-1.912,12.843,1],[30.541,-1.486,24.066,1],[29.43,-.999,5.51,1],[19.43,-4.796,6.732,1],[28.208,-2.087,35.066,1],[23.208,-1.788,2.621,1],[23.319,-3.787,23.066,0],[21.319,-4.707,5.732,1],[23.208,.812,33.843,1],[12.541,-1.457,12.954,1],[23.319,-2.13,11.621,0],[10.097,2.804,24.288,1],[26.319,-.884,33.954,1],[13.652,3.117,26.51,1],[26.652,-.782,28.843,1],[29.43,-1.377,29.621,1],[23.763,-2.127,27.732,1],[28.208,-2.19,24.177,1],[20.208,-5.147,10.177,1],[24.874,-1.155,23.954,1],[28.763,-1.02,5.621,1],[11.986,-1.536,10.954,1],[23.652,-1.261,22.399,1],[28.097,-2.978,11.399,1],[24.319,-1.609,19.621,1],[31.874,-1.096,21.288,1],[12.541,1.313,31.177,1],[29.541,1.627,32.732,1],[27.986,-.22,29.843,1],[32.541,-.674,4.066,1],[24.652,-.969,30.066,0],[28.763,-.364,27.732,1],[18.43,-4.735,6.177,1],[28.097,-1.675,20.843,1],[10.874,2.706,24.621,1],[12.319,3.24,25.732,1],[29.874,.283,26.066,1],[32.208,-.555,31.621,1],[26.652,-1.243,24.954,1],[29.208,-1.979,35.399,1],[21.319,-4.775,7.843,1],[10.208,.914,21.066,1],[28.874,-1.281,22.177,1],[29.097,-1.272,21.621,1],[26.208,-2.634,20.732,1],[23.208,-1.642,3.51,1],[22.208,.049,34.954,1],[28.874,-2.976,9.066,1],[30.208,-2.244,29.399,1],[10.43,.967,20.843,0],[24.541,-.966,35.177,1],[31.541,-.267,20.288,1],[24.097,-2.164,28.732,1],[32.097,-2.496,25.288,1],[11.208,2.095,28.621,1],[31.541,-1.518,7.843,1],[25.763,.48,10.177,1],[31.986,-1.56,24.177,1],[27.208,-1.909,6.732,1],[24.319,-.045,7.843,1],[26.208,-3.256,8.066,1],[26.208,-.769,32.843,1],[13.208,2.809,33.621,1],[22.652,-4.151,7.177,1],[29.097,-2.185,8.51,1],[31.43,-1.173,9.177,1],[11.763,3.438,25.843,1],[26.43,-4.588,9.843,0],[11.763,-1.444,12.843,1],[29.319,-2.092,8.51,1],[18.097,-6.131,24.621,1],[32.319,-1.61,8.621,1],[28.208,-2.145,24.288,1],[29.208,-1.028,5.399,1],[29.319,-2.322,11.843,1],[25.874,-1.081,23.732,1],[27.097,-2.763,8.399,1],[12.986,-1.61,11.732,1],[11.541,-.204,19.954,1],[19.097,-4.849,9.51,1],[18.319,-4.142,31.066,1],[11.986,2.186,28.399,1],[29.319,-2.787,19.399,0],[19.319,-6.143,19.843,1],[30.43,-1.335,23.51,1],[30.986,-.86,24.732,0],[20.319,-5.236,6.066,1],[25.43,.136,10.843,1],[27.208,-.687,27.51,1],[30.874,-1.45,23.066,1],[29.43,-3.509,12.843,1],[11.763,2.857,26.399,1],[25.097,.142,10.843,1],[18.541,-5.765,11.621,1],[29.097,-1.329,2.177,1],[24.319,-1.512,29.51,1],[10.541,-.09,20.288,1],[27.763,-.14,32.066,1],[9.652,-2.09,11.066,0],[31.763,-2.157,26.621,1],[13.763,-1.607,12.843,1],[26.652,-1.917,18.954,1],[18.874,-6.128,21.621,1],[23.541,-1.379,21.177,1],[29.652,-1.979,28.843,1],[11.319,.816,21.177,0],[25.874,-1.607,26.066,1],[28.319,-1.08,6.066,1],[27.763,-.062,12.621,0],[19.208,-6.323,21.177,1],[27.986,-.491,26.954,1],[25.986,-2.706,21.177,0],[28.541,.603,32.732,1],[27.208,-.425,31.399,1],[24.541,-.792,33.954,1],[28.319,-1.343,6.51,1],[30.763,-1.201,27.51,1],[24.43,-1.59,29.177,1],[31.208,-.389,5.51,1],[26.541,1.3,5.621,1],[30.43,-2.019,32.954,1],[10.874,2.587,23.288,1],[28.541,-1.434,19.954,1],[27.319,-1.908,21.51,1],[28.986,.863,31.621,1],[29.43,.084,25.843,1],[18.319,-4.646,6.177,1],[31.763,-1.407,11.399,1],[24.541,-1.263,22.066,1],[26.097,-2.591,21.399,1],[24.43,-1.434,4.51,1],[32.541,-.604,18.843,1],[23.319,-3.037,18.843,1],[30.43,-1.678,28.732,1],[24.541,-1.78,26.621,1],[22.652,-1.815,12.177,1],[13.097,-2.079,13.177,1],[32.097,-.723,4.399,1],[29.763,1.278,31.177,1],[31.208,-3.421,12.732,1],[33.208,-1.353,24.177,1],[29.097,-2.309,35.621,0],[18.541,-5.974,21.066,1],[10.097,2.859,24.066,0],[9.763,-1.886,13.288,1],[30.319,-.91,6.177,1],[29.208,-1.207,6.621,1],[12.208,1.578,22.177,1],[24.652,-1.755,28.732,1],[30.319,-.567,3.732,1],[18.986,-5.03,6.621,1],[31.763,-1.57,8.843,1],[22.541,-2.324,5.177,1],[32.541,-1.411,24.288,1],[29.319,-2.691,9.621,1],[18.319,-5.942,11.399,1],[29.874,-1.78,35.066,1],[32.208,-1.605,8.621,1],[25.208,.333,9.066,1],[25.097,.182,8.51,1],[19.319,-6.352,20.732,1],[28.319,-1.449,22.843,1],[12.43,2.978,25.177,1],[30.097,-1.719,34.954,1],[24.763,-.683,33.954,1],[12.874,2.707,33.732,1],[23.763,-1.182,23.066,1],[24.319,-1.695,19.954,1],[30.097,-1.821,10.288,1],[27.541,1.394,4.954,1],[28.097,-1.633,3.066,1],[19.43,-4.771,7.288,1],[25.874,.582,10.066,1],[27.652,-1.77,21.843,1],[13.097,1.313,31.954,1],[18.763,-5.827,19.51,1],[27.097,-2.323,23.177,0],[28.763,-2.087,34.51,1],[28.652,-4.235,12.621,1],[27.874,-3.423,9.066,1],[30.541,.303,26.51,1],[13.208,-1.377,10.621,0],[23.319,-1.715,10.621,1],[28.874,-1.365,20.066,1],[30.652,-.035,25.177,0],[23.097,.699,33.843,1],[31.763,-1.921,29.954,1],[28.763,-3.999,12.288,1],[31.208,-2.163,25.954,1],[11.874,-.417,34.843,0],[18.097,-6.266,23.732,1],[23.208,-1.478,4.288,1],[28.874,-1.299,2.621,1],[18.43,-6.142,27.51,1],[10.208,3.176,26.066,1],[28.43,-3.024,10.399,0],[23.986,-3.511,11.177,1],[24.652,.624,7.066,1],[13.986,3.11,25.954,1],[19.097,-5.915,23.732,1],[25.541,.738,7.399,1],[25.319,-1.621,32.843,1],[30.319,-1.989,12.066,1],[23.097,-2.212,21.621,0],[22.43,-3.518,21.51,1],[27.208,-2.209,34.51,1],[22.652,.281,34.399,1],[30.874,-.843,19.732,1],[29.652,-1.274,7.843,1],[27.541,-.787,25.177,1],[23.097,-1.503,29.954,1],[26.208,-1.947,19.288,1],[25.319,.055,11.177,1],[18.874,-5.561,11.732,1],[11.541,2.477,27.732,1],[32.874,-.637,3.843,1],[27.541,-3.724,9.288,1],[32.652,-.864,5.51,1],[26.652,-.618,34.51,0],[11.541,2.955,24.954,1],[10.208,2.205,23.621,1],[13.541,3.168,34.621,1],[12.097,-1.592,12.288,1],[29.097,-1.386,21.066,1],[13.541,2.877,26.066,1],[12.986,-.222,19.399,1],[30.43,-1.881,9.066,1],[24.097,-3.699,10.954,1],[10.986,2.276,27.399,1],[27.208,-2.319,7.51,1],[13.097,3.008,24.621,1],[26.763,-4.327,9.621,1],[30.208,-1.049,20.066,1],[12.319,1.847,22.621,1],[29.763,.97,30.843,1],[13.874,3.295,34.51,1],[22.986,-5.205,8.288,0],[32.208,-.864,4.843,1],[18.652,-5.918,19.399,1],[23.319,-4.879,8.732,1],[29.874,-3.313,12.621,1],[27.652,-.947,25.51,1],[25.319,-1.677,26.732,1],[27.208,-4.459,10.399,1],[29.097,-1.091,5.066,1],[30.652,-.493,4.954,1],[32.874,-.919,22.51,1],[27.763,-.602,25.177,1],[31.43,-.85,31.399,1],[25.319,.193,10.288,1],[20.874,-6.198,26.399,0],[32.652,-.499,18.843,1],[17.986,-6.388,29.51,0],[27.208,-.426,30.399,1],[12.208,.721,31.732,1],[29.652,-.116,26.621,1],[11.874,-.256,19.288,1],[13.763,2.541,31.177,1],[30.763,-1.044,2.288,1],[18.986,-5.853,19.288,1],[25.097,-.526,34.066,1],[30.319,-1.202,23.288,1],[10.43,-.11,19.843,1],[13.097,2.708,32.732,1],[30.097,-.614,3.732,1],[26.874,-2.174,20.177,1],[31.763,-2.329,27.288,1],[29.097,-.5,26.51,1],[18.763,-6.105,20.177,1],[28.208,.012,29.732,1],[22.208,-1.713,3.621,1],[25.208,-1.673,26.954,1],[31.43,-.713,19.399,1],[29.208,-.504,28.288,1],[26.208,-2.106,22.288,1],[18.541,-5.989,30.51,1],[25.43,-1.865,19.732,1],[23.763,-1.803,10.399,1],[31.43,-1.213,9.288,1],[29.319,-1.479,7.843,1],[30.43,-1.908,33.954,1],[18.43,-4.609,10.066,1],[31.43,-.516,6.399,0],[13.319,-2.269,10.843,0],[27.763,.195,30.843,1],[30.763,-1.813,35.066,1],[24.43,-1.196,22.51,1],[20.652,-4.041,8.177,1],[31.541,-.722,5.954,0],[22.541,-.819,27.732,0],[26.208,-1.509,25.843,1],[33.208,-.552,2.066,1],[32.097,-1.047,29.066,1],[22.652,-3.393,22.288,0],[33.319,-.537,2.177,0],[28.319,.387,32.399,1],[25.43,-1.496,32.732,1],[31.208,-1.487,10.399,1],[22.763,-2.013,5.288,1],[12.986,2.92,34.399,1],[23.652,-1.425,30.399,1],[30.208,.413,24.843,1],[30.097,-1.84,34.399,1],[30.652,-1.55,9.51,1],[25.652,-1.625,3.288,1],[18.43,-6.178,27.177,1],[24.541,.383,7.51,1],[28.763,-1.444,20.399,1],[32.541,-.672,2.51,1],[27.874,-.521,27.066,1],[29.652,-2.176,19.399,0],[25.097,-1.152,22.51,1],[31.763,-.748,30.732,1],[23.208,-.94,35.843,0],[13.097,1.433,21.732,0],[26.208,-1.912,19.066,1],[26.874,-.583,12.732,1],[18.541,-6.009,24.177,1],[24.43,-1.008,35.066,1],[10.652,1.653,22.399,1],[19.874,-5.293,10.954,1],[31.319,-2.158,25.954,1],[23.763,-.588,8.621,0],[22.874,-1.613,26.066,0],[31.208,-1.471,9.732,1],[27.208,-.64,26.732,1],[22.541,-.779,27.843,0],[26.652,-2.292,20.51,1],[27.986,-.317,24.954,1],[18.986,-4.768,8.843,1],[27.763,-.715,28.954,1],[29.986,1.31,31.732,1],[31.763,-1.667,8.177,1],[25.874,-.792,29.288,1],[23.874,-1.84,28.288,1],[30.874,-3.452,35.51,0],[25.874,-3.558,1.954,0],[26.874,-2.143,21.288,1],[30.986,-2.189,29.843,1],[10.319,3.34,26.621,1],[12.874,2.791,33.954,1],[12.43,.966,31.954,1],[24.43,-1.329,21.51,1],[27.43,1.346,5.288,1],[11.541,-.607,32.066,0],[26.43,-.82,28.51,1],[11.874,1.568,22.177,1],[28.652,-2.05,34.954,1],[26.208,-2.087,22.51,1],[13.541,-1.79,11.843,1],[25.43,.42,9.51,1],[24.319,-1.272,22.066,1],[23.986,-1.894,28.177,1],[27.208,-1.721,18.954,1],[13.763,-.046,19.288,0],[29.208,1.029,33.621,1],[10.319,-.105,20.51,1],[23.874,-1.317,21.288,1],[19.208,-4.905,6.399,1],[20.874,-5.494,10.399,1],[31.208,-.916,2.732,1],[10.541,-.92,10.843,1],[25.319,.403,7.843,1],[29.319,-.231,26.288,1],[27.43,-1.54,6.399,1],[26.763,-1.578,19.621,1],[12.541,2.751,24.51,1],[28.874,-1.471,20.732,1],[13.319,.197,19.843,1],[23.097,-2.313,28.843,1],[27.43,-.622,27.177,1],[24.986,-.186,11.843,1],[30.652,-1.471,8.288,1],[23.208,-1.12,31.51,1],[27.541,-1.739,22.51,1],[18.319,-4.159,31.177,1],[18.208,-3.953,5.732,1],[10.541,2.312,23.177,1],[28.874,-1.871,23.621,1],[23.319,-.494,6.51,0],[24.763,-1.138,23.621,1],[12.43,-.139,19.843,1],[18.097,-6.101,30.732,1],[22.541,-3.45,20.954,1],[11.763,1.153,21.51,1],[25.874,.648,9.51,1],[32.319,-.7,2.177,1],[25.652,-1.346,24.954,1],[33.097,-.63,5.177,1],[25.541,-1.44,20.51,1],[25.097,-.498,33.843,1],[27.319,-.879,25.066,1],[25.986,-.931,28.621,1],[12.319,-1.322,12.732,1],[27.652,-1.661,4.51,1],[22.763,-4.63,24.399,1],[32.763,-1.45,23.954,1],[30.541,-.729,20.399,1],[29.763,-.912,5.954,1],[31.874,-1.189,6.954,1],[31.986,-2.402,27.288,1],[19.652,-4.784,5.954,1],[11.43,-.894,12.954,1],[29.43,-2.587,8.954,1],[31.874,-.784,2.51,1],[30.763,-2.417,30.399,1],[11.319,2.69,26.843,1],[25.986,-2.658,21.399,1],[26.43,-.851,27.621,1],[23.986,-2.124,12.066,1],[32.986,-1.419,23.732,1],[31.541,-.795,4.399,1],[24.43,-1.489,4.399,1],[13.208,1.624,35.177,0],[26.097,-1.252,30.621,1],[30.652,-1.084,19.51,1],[18.652,-6.039,19.177,1],[30.652,-1.995,33.066,1],[25.986,-1.203,35.066,1],[29.319,-5.629,36.288,0],[10.319,.93,21.399,1],[29.763,-2.026,10.621,1],[18.208,-6.129,29.621,1],[21.097,-4.405,30.066,1],[26.652,.122,11.954,1],[18.652,-6.014,24.732,1],[27.763,-.648,28.51,1],[19.986,-5.211,5.621,0],[24.763,.945,6.288,1],[28.43,-3.238,9.288,1],[30.541,-1.848,8.954,1],[18.652,-5.985,20.843,1],[26.763,-2.966,4.732,1],[25.43,-1.544,28.177,1],[23.43,-.219,7.066,1],[25.652,.372,8.954,1],[13.319,-2.043,13.51,1],[25.208,-1.203,24.177,1],[19.208,-5.769,19.399,1],[28.097,-5.314,35.843,0],[29.319,1.378,32.399,1],[29.208,-1.426,7.732,1],[28.652,-2.026,35.177,1],[20.874,-4.678,29.399,1],[22.319,-1.155,27.954,1],[23.986,-1.361,21.066,1],[20.43,-4.974,6.843,1],[31.097,-2.543,27.066,1],[11.208,-.805,19.066,1],[32.763,-1.551,8.177,1],[32.43,-.404,19.954,1],[30.319,-1.652,9.843,1],[13.874,3.323,25.066,1],[11.652,-1.509,11.843,0],[29.097,-2.343,10.954,1],[21.652,-6.327,21.51,1],[32.43,-1.227,22.51,1],[25.541,.587,7.843,1],[26.874,-.73,27.066,1],[13.208,3.395,26.177,1],[32.319,-.353,20.066,1],[17.986,-6.125,30.732,1],[26.652,-4.659,10.288,1],[26.874,-3.94,9.066,1],[26.874,-4.797,10.732,1],[26.319,.992,4.954,1],[26.43,-.739,33.51,1],[12.43,1.28,21.51,0],[23.986,-1.163,31.066,1],[24.763,-.728,34.51,1],[25.652,.386,8.621,1],[12.319,-1.852,13.399,1],[23.763,-1.275,22.288,1],[9.986,-1.536,12.51,1],[29.652,-1.178,24.177,1],[32.541,-1.401,24.399,1],[24.541,-2.228,31.177,1],[12.097,2.227,28.066,1],[28.763,.881,32.843,1],[31.763,-2.047,27.621,1],[31.43,-.627,19.621,1],[12.652,3.209,26.399,1],[31.208,-.611,6.732,1],[32.319,-1.272,22.288,1],[11.986,3.254,25.288,1],[23.43,-6.329,26.843,0],[31.986,-.809,5.177,1],[33.097,-.96,9.177,1],[27.097,-4.208,9.732,1],[32.43,-.776,5.732,1],[30.874,-1.55,8.288,1],[19.208,-5.762,19.288,1],[29.097,-2.802,9.288,1],[18.319,-4.208,31.51,0],[22.319,-1.69,30.732,1],[27.43,-1.872,21.066,1],[26.541,-2.275,21.621,1],[26.097,-1.167,35.621,0],[32.874,-.329,20.954,0],[12.874,1.313,28.843,1],[23.541,-3.261,5.732,1],[26.652,1.023,6.177,1],[12.43,-1.541,35.399,0],[31.097,-1.637,11.288,1],[27.43,1.371,5.177,1],[22.874,-3.867,6.843,0],[30.319,-.633,4.51,1],[12.208,3.094,26.288,1],[26.763,-2.226,20.51,1],[24.43,-.062,10.177,1],[31.986,-1.271,32.288,1],[13.43,-1.731,11.732,1],[9.763,2.272,24.399,1],[32.541,-.778,32.066,1],[22.986,-.372,35.177,1],[25.652,-1.11,24.066,1],[29.208,-.081,25.843,1],[32.541,-2.152,26.843,1],[23.652,-1.109,32.399,1],[23.874,-1.471,4.954,0],[30.319,-1.292,6.843,1],[20.208,-5.195,10.732,1],[26.43,-.917,30.954,1],[32.208,-.708,1.954,1],[28.874,-1.168,6.066,1],[12.208,3.118,26.177,1],[32.652,-.507,5.954,1],[24.986,-1.207,22.288,1],[22.319,-1.591,31.954,1],[11.097,2.688,23.843,0],[19.097,-5.126,7.399,1],[29.986,-1.883,10.399,1],[31.763,-.676,6.066,1],[25.763,-3.596,4.399,1],[25.986,-2.375,18.843,0],[31.208,-1.382,9.066,1],[31.874,-1.261,29.288,1],[24.541,-1.168,23.732,1],[24.208,-1.149,23.621,1],[22.097,-2.992,26.843,0],[26.208,.663,9.621,1],[32.763,-.336,6.066,1],[24.763,-1.032,32.843,1],[26.986,-1.969,6.621,1],[24.874,-1.23,4.51,1],[11.986,1.903,22.732,1],[30.763,-1.59,21.51,1],[30.097,-.899,4.954,1],[32.874,-2.295,27.51,1],[31.097,-1.62,11.177,1],[10.986,3.35,26.066,1],[25.652,.919,6.51,1],[13.874,2.964,32.732,1],[12.319,-.438,35.177,0],[26.652,-3.638,23.621,0],[28.652,.871,31.066,1],[28.097,-.581,25.51,1],[21.541,-4.752,7.288,1],[19.097,-6.275,21.177,1],[12.986,1.742,31.177,1],[24.43,-1.292,24.177,1],[18.208,-4.696,9.621,0],[29.986,-2.276,9.399,1],[30.986,-.999,1.954,1],[32.986,-.618,3.621,1],[23.097,-3.117,22.177,1],[32.763,-2.397,26.066,1],[18.874,-5.906,25.066,1],[32.541,-.098,7.066,1],[9.652,3.034,26.621,1],[24.763,-.267,11.954,1],[18.652,-5.611,12.51,1],[33.208,-2.415,27.732,1],[11.43,3.214,25.399,1],[31.319,-.775,19.399,1],[12.097,.198,19.51,1],[12.541,3.245,25.954,1],[27.986,-1.645,21.954,1],[23.43,-2.161,28.399,1],[32.097,-4.484,12.621,1],[12.208,-1.709,13.288,1],[30.208,-1.254,7.066,1],[24.763,-1.755,27.621,1],[29.43,-1.199,7.177,1],[24.097,.137,34.51,1],[25.43,.103,11.288,1],[11.208,1.695,23.732,0],[31.986,-1.947,30.399,1],[24.097,-1.147,22.954,1],[28.986,-1.061,5.288,1],[13.43,2.833,32.621,1],[12.097,3.052,26.288,1],[24.874,-1.776,26.621,1],[24.763,.106,9.399,1],[33.208,-.588,4.066,1],[30.097,-1.942,33.954,1],[32.986,-.5,5.732,1],[25.097,-3.228,31.177,0],[27.43,-1.714,18.954,1],[18.541,-5,6.399,1],[33.319,-2.106,25.621,0],[25.986,-1.347,20.621,1],[10.097,1.9,28.177,1],[11.763,.193,19.954,0],[12.763,2.446,27.732,1],[32.097,-2.053,26.399,1],[26.541,1.327,5.399,1],[26.986,-2.247,7.288,1],[27.986,-4.341,12.288,0],[30.43,-.922,6.399,1],[29.208,-1.257,21.51,1],[28.652,-.032,24.732,1],[24.652,-1.898,28.399,1],[28.652,-1.383,4.621,1],[23.319,.886,34.066,1],[30.097,-1.755,30.288,1],[32.986,-1.303,8.288,1],[27.541,-4.734,11.177,1],[17.986,-6.25,19.843,1],[26.652,-1.404,25.621,1],[22.986,-1.214,31.843,1],[22.652,-2.098,5.51,1],[27.208,-.688,26.177,1],[12.652,3.064,25.288,1],[29.986,-1.334,6.954,1],[27.43,-1.764,22.621,1],[24.541,.737,5.51,1],[32.319,-2.001,10.066,1],[25.43,-5.361,28.732,0],[20.208,-6.383,30.621,1],[31.874,-1.293,21.843,1],[24.208,.47,7.066,1],[25.319,-1.113,22.954,1],[10.874,2.768,24.732,1],[24.208,-1.421,30.288,0],[19.208,-5.751,11.843,0],[25.763,-1.548,26.621,1],[29.541,1.653,32.843,1],[9.986,-.532,19.954,1],[12.097,.59,31.51,1],[27.208,-.757,28.621,1],[22.986,-3.743,7.288,0],[11.652,-.34,32.066,0],[26.541,-1.146,24.51,1],[27.43,-.12,30.954,1],[32.319,-1.869,9.843,1],[26.541,1.197,5.843,1],[23.097,-6.315,26.732,0],[25.986,-1.176,24.399,1],[21.097,-4.933,6.954,1],[11.986,-1.555,10.732,1],[20.541,-4.941,7.177,1],[13.208,3.031,34.621,1],[30.986,-.452,5.843,1],[26.874,-.471,12.51,1],[25.097,.995,6.288,1],[31.874,-1.558,23.732,1],[27.986,-1.613,3.621,1],[22.43,-1.878,3.066,1],[32.763,-2.346,11.621,1],[27.43,-2.227,34.177,1],[23.43,-1.744,10.621,1],[12.097,.974,29.177,1],[31.652,-.783,4.288,1],[32.763,-.975,22.954,1],[27.319,-.663,27.51,1],[27.652,-3.604,9.177,1],[27.208,-3.638,2.51,1],[11.874,1.901,22.954,1],[19.874,-5.233,10.621,1],[22.43,-3.271,25.732,0],[12.763,-1.667,12.954,1],[23.319,-2.37,12.177,1],[27.208,-.725,27.954,1],[28.43,-.424,27.51,1],[32.097,-1.616,9.066,1],[25.097,-1.404,21.066,1],[28.652,-1.3,2.51,1],[23.763,-1.365,21.066,1],[23.986,-1.629,2.954,1],[32.319,-.616,6.066,1],[33.208,-1.952,10.399,1],[25.097,-1.678,20.066,1],[13.43,3.484,26.51,0],[28.541,-.4,26.843,1],[24.986,-1.564,20.399,1],[27.652,-.533,26.51,1],[26.874,-2.864,4.51,1],[23.097,-2.282,28.732,1],[21.097,-5.07,6.177,1],[30.097,-1.832,24.288,1],[28.097,-1.448,4.732,1],[29.319,1.281,31.954,1],[28.763,-4.525,35.954,0],[24.541,.741,6.621,1],[25.319,-1.113,22.843,1],[23.874,.527,6.621,1],[23.874,-.158,7.954,1],[18.652,-6.154,23.621,1],[32.319,-.163,19.732,1],[29.319,-.478,28.177,1],[11.208,1.568,21.732,1],[10.763,2.441,23.732,1],[24.43,-1.517,20.621,1],[23.763,-1.17,31.066,1],[30.652,-1.737,9.177,1],[12.652,2.715,24.288,1],[12.541,-1.508,12.621,1],[26.097,-.945,26.732,1],[30.097,-1.558,30.066,1],[30.652,-1.214,22.843,1],[28.986,-.245,25.843,1],[13.43,-1.543,12.399,1],[13.763,1.651,32.177,1],[30.43,-1.548,23.732,1],[24.763,-1.031,35.51,0],[13.874,1.962,31.843,1],[29.763,1.404,31.954,1],[21.541,-4.028,8.399,1],[26.763,-2.759,34.732,0]],Os=[[25.874,-.82,34.177,.392],[25.208,.113,7.954,.802],[26.43,-1.317,24.399,.917],[25.43,-1.754,27.843,.766],[29.986,-1.792,8.288,.955],[23.541,-1.763,4.066,.906],[12.097,3.139,25.399,.817],[21.097,1.228,35.066,.864],[10.763,-.109,20.399,.434],[28.986,-1.008,3.843,.737],[30.763,-1.775,32.177,.442],[32.763,-.814,1.954,.539],[28.986,-1.53,20.066,.799],[26.541,-.469,12.288,.632],[13.763,2.395,27.288,.601],[33.097,-4.5,12.843,.741],[32.652,-.304,6.843,.391],[27.097,-.565,30.843,.975],[30.652,-.325,24.843,.758],[29.763,-.653,27.954,.779],[10.43,2.063,28.066,.444],[27.652,-1.903,6.843,.96],[31.541,-1.074,18.954,.407],[30.763,-1.906,10.954,.852],[12.763,2.629,34.399,.898],[22.652,-1.497,32.51,.533],[28.208,-2.279,35.066,.734],[12.541,1.121,31.177,.737],[26.208,-2.826,20.732,.831],[10.874,2.395,23.288,.9],[32.097,-.915,4.399,.74],[33.208,-1.545,24.177,.895],[28.319,-1.641,22.843,.947],[23.986,-3.703,11.177,.45],[18.541,1.123,34.954,.776],[27.541,-3.916,9.288,.644],[30.763,-2.005,35.066,.971],[32.097,-1.239,29.066,.898],[13.319,.005,19.843,.907],[31.874,-1.485,21.843,.798],[33.208,-2.144,10.399,.618],[27.652,-.725,26.51,.705],[19.097,-.769,32.399,.939],[26.541,-4.139,2.288,.54],[23.541,-.316,35.177,.394],[29.097,-3.933,12.843,.858],[32.986,-2.648,26.732,.487],[9.652,2.588,25.51,.436],[22.319,-2.015,1.843,.637],[26.208,-3.44,4.732,.837]],Ws=[[17.986,-2.737,32.066,1],[21.097,1.432,35.066,1],[16.874,1.459,33.288,0],[15.43,1.517,32.288,1],[17.43,1.606,33.288,1],[14.097,3.444,35.066,1],[16.874,-3.727,31.399,0],[16.652,3.955,34.954,1],[14.208,.25,36.177,0],[16.986,3.94,34.51,0],[17.874,-2.882,31.843,1],[19.319,1.398,33.954,1],[22.652,-1.293,32.51,1],[21.319,-.76,35.621,0],[23.208,.824,33.843,1],[19.652,1.597,33.732,1],[20.208,-.11,32.51,0],[16.097,4.15,33.399,0],[17.43,.794,35.621,1],[14.874,3.678,33.399,1],[15.874,-3.742,36.399,0],[22.208,.061,34.954,1],[17.097,2.866,34.066,0],[18.874,1.144,35.399,1],[14.652,1.432,36.066,0],[14.541,2.066,32.177,1],[18.319,-4.13,31.066,1],[20.43,.475,32.954,0],[15.319,3.953,33.732,1],[15.208,2.541,32.843,0],[19.652,1.701,33.177,1],[17.541,-.356,32.399,1],[20.986,1.396,35.288,1],[18.874,1.388,35.066,1],[23.541,-.411,32.954,0],[14.541,3.615,34.621,1],[14.319,3.534,35.177,1],[16.763,-2.05,36.288,0],[17.097,1.334,35.066,0],[19.097,1.248,34.621,1],[23.097,.711,33.843,1],[21.208,1.25,35.51,0],[14.43,3.313,33.066,1],[22.652,.293,34.399,1],[15.097,3.819,33.843,1],[18.541,1.327,34.954,1],[17.208,-.641,32.066,0],[16.43,3.788,35.288,0],[13.874,3.307,34.51,1],[17.319,1.457,34.621,1],[17.763,1.147,34.399,1],[21.986,-1.778,32.51,0],[14.763,3.72,34.399,1],[13.763,2.553,31.177,1],[16.541,-.559,32.066,0],[19.874,.918,35.954,0],[16.986,4.068,34.732,1],[17.097,-1.904,36.288,0],[15.986,-3.396,31.732,1],[21.763,-1.94,31.51,1],[17.319,1.561,33.399,1],[23.208,-.928,35.843,0],[15.763,-3.177,36.288,0],[13.763,1.538,35.621,0],[15.097,2.265,35.843,0],[21.652,-3.878,35.843,0],[19.43,1.533,32.954,1],[17.43,1.486,34.51,1],[16.097,.57,32.177,0],[17.097,-.646,32.066,0],[17.652,.952,34.732,1],[19.986,1.735,33.954,1],[23.208,-1.108,31.51,1],[18.319,-4.147,31.177,1],[14.541,3.357,32.954,1],[14.097,1.999,32.066,1],[14.652,2.281,31.732,1],[15.097,3.794,33.954,1],[19.43,1.532,33.51,1],[17.986,1.006,35.51,1],[20.763,.765,33.066,1],[18.319,1.162,35.399,1],[14.541,2.243,35.843,0],[21.541,1.672,34.732,1],[23.986,-1.151,31.066,1],[17.763,-.311,32.51,1],[21.208,1.349,34.177,1],[15.43,3.378,35.621,0],[15.541,4.148,34.954,1],[17.43,.821,35.066,1],[17.541,1.577,32.954,0],[18.319,-4.196,31.51,0],[15.541,4.113,33.51,1],[14.541,1.924,35.954,0],[14.43,3.34,33.177,1],[18.541,.846,32.732,1],[22.986,-.36,35.177,1],[23.652,-1.097,32.399,1],[22.319,-1.579,31.954,1],[18.874,-.691,31.954,0],[14.763,2.081,31.954,0],[20.986,1.879,33.954,1],[13.874,2.976,32.732,1],[16.874,-2.001,36.288,0],[17.652,-.42,36.066,0],[18.874,-3.88,31.399,1],[22.097,-1.747,32.177,0],[21.097,1.882,33.732,0],[18.208,-2.797,31.843,1],[21.208,1.286,33.732,0],[19.208,1.022,35.732,0],[23.319,.898,34.066,1],[22.986,-1.202,31.843,1],[21.652,1.591,33.621,1],[15.208,-3.219,36.177,0],[20.652,.673,33.066,1],[20.319,1.791,32.954,0],[15.208,2.34,35.843,0],[19.763,-3.594,32.066,1],[23.541,1.177,34.399,0],[16.986,-.491,32.399,1],[18.652,.937,32.954,1],[20.097,-3.554,31.843,1],[17.097,-1.281,31.732,0],[16.541,-.871,31.954,0],[23.763,-1.158,31.066,1],[16.097,-3.551,31.621,0],[19.986,1.738,35.732,0],[14.541,3.384,33.066,1],[13.763,1.663,32.177,1],[20.319,1.914,34.843,0],[13.874,1.974,31.843,1],[18.208,.588,32.621,0],[20.097,-3.543,31.51,1],[21.652,1.782,35.066,1],[16.319,4.441,33.732,1],[14.319,.932,36.066,0],[23.43,-.207,35.399,1],[16.874,.579,35.621,1],[22.541,.073,33.177,1],[21.763,1.678,33.732,1],[19.097,-.565,32.399,1],[20.541,.511,32.843,1],[20.208,1.848,34.288,1],[17.43,-1.003,36.177,0],[19.652,1.45,32.843,0],[18.319,1.13,35.51,1],[21.43,-.631,35.621,1],[15.097,3.82,33.399,1],[15.43,2.988,33.066,0],[17.208,-3.451,31.399,1],[16.319,3.807,35.177,1],[14.43,3.421,33.51,1],[13.874,3.27,34.066,1],[20.986,.916,32.954,1],[20.652,1.707,34.621,0],[14.986,1.279,32.51,1],[16.541,-4.059,31.51,0],[15.097,-2.698,36.066,0],[20.986,.951,33.066,1],[22.986,-1.212,31.177,1],[22.319,-.193,33.066,1],[18.319,-.358,32.288,0],[23.541,-1.126,32.066,1],[16.319,4.36,33.954,1],[18.541,-3.095,31.732,0],[22.208,-3.136,36.066,0],[13.763,3.289,34.843,1],[14.874,2.067,31.843,0],[23.541,-.112,35.177,1],[14.43,2.033,32.288,1],[16.097,3.413,33.177,1],[23.763,-1.051,32.843,1],[19.097,-3.887,31.177,0],[21.208,1.024,32.954,0],[19.43,.081,36.066,0],[23.541,-1.21,30.954,1],[22.986,-1.277,32.066,1],[21.874,1.808,34.066,1],[17.208,2.873,33.843,0],[17.097,3.235,34.288,0],[18.319,1.24,35.177,1],[17.541,-.452,36.066,0],[14.097,3.352,33.954,1],[19.208,1.325,34.399,1],[15.874,2.309,32.954,0],[16.763,1.473,33.066,1],[16.43,4.199,33.51,0],[19.097,1.292,33.51,1],[16.652,3.717,33.288,1],[19.097,1.271,34.066,1],[19.652,-.39,32.51,0],[16.097,-1.363,36.066,0],[22.874,.491,34.288,1]];var Ti=`
 uniform float day,storm,flash,clock,beam,seconds5;
 uniform vec3 solar,lamp,dir;
${pt}
 attribute vec3 dye;
 attribute vec2 arm;
 varying vec3 col;
 varying float fog,t;
 ${Oe}
 void main(){
    vec3 p=position;
    float f=arm.x;
    vec3 W=fieldWind(p.xz,clock,seconds5);
    float flutter=.047*sin(5.43*clock+9.7*p.x+3.87*p.z+.527*abs(arm.y));
    p.xz+=W.xy*f*f*(.43+.361*W.z)+vec2(.02+flutter,flutter*.835)*f;
    p.y+=f*flutter*.36-f*f*.174*length(W.xy);
    vec3 n=normalize(normal);
    float d=length(p-cameraPosition);
    float D=abs(dot(n,solar));
    float bridge=smoothstep(12.,14.,p.z)*(1.-smoothstep(17.7,18.9,p.z))*(1.-smoothstep(-3.,-1.7,p.y));
    float sky=1.-.61*bridge;
    vec3 a=mix(vec3(.525,.646,.747),vec3(.141,.173,.196),storm);
    vec3 l=a*(.49+.366*abs(n.y)+.186*f)*sky;
    l+=day*vec3(.976,.863,.617)*D*(.26+.49*f)*sky;
    l+=flash*vec3(.63,.777,.849);
    vec3 delta=p-lamp;
    float bb=filteredTorch(p);
    l+=bb*vec3(1.14,1.07,.892);
    vec3 windowDelta=p-vec3(14.92,-3.52,21.636);
    l+=vec3(.807,.513,.273)/(1.+dot(windowDelta,windowDelta));
    fog=1.-exp(-d*mix(.0049,.029,storm));
    col=dye*l;
    t=arm.y;
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
 }
`,Li=`
 varying vec3 col;
 varying float fog,t;
 uniform float day,flash;
 void main(){
   vec3 fogColor=mix(vec3(.094,.127,.157),vec3(.45,.529,.592),day)+.31*flash;
   float nerve=1.-smoothstep(.035,.091+.67*fwidth(t),abs(t));
   vec3 c=col*(1.03+.198*nerve+.098*t+.079*t*t);
   gl_FragColor=vec4(mix(c,fogColor,fog),1.);
 }`;function Js(e){let t=[],o=[],a=[],l=[],r=2332877,i=()=>(r=Math.imul(r,1664525)+1013904223>>>0)/4294967296,{sin:m,cos:B,PI:n}=Math,f=(Q,y,u=1)=>[Q[0]+y[0]*u,Q[1]+y[1]*u,Q[2]+y[2]*u],c=(Q,y)=>[Q[0]*y,Q[1]*y,Q[2]*y];function p(Q,y,u,C,E=1){return t.push(...Q),o.push(y[0]*E,y[1]*E,y[2]*E),a.push(u,C),t.length/3-1}function s(Q,y,u,C,E,P=0,L=0){let k=[u*B(C),.08*u,u*m(C)],I=p(f(Q,k,-1),E,P,-1,.63);p(f(Q,k),E,P,1,.81),p(f(y,k,-.65),E,L,-1,1),p(f(y,k,.65),E,L,1,1),l.push(I,I+1,I+2,I+1,I+3,I+2)}function x(Q,y,u,C,E,P){let L=f(Q,y,.468),k=p(Q,C,E,0,.54),I=f(L,[0,Math.hypot(...u)*.316,0]);p(f(L,u,-1),C,(E+P)*.5,-1,.82),p(I,C,(E+P)*.5,0,1.056),p(f(L,u),C,(E+P)*.5,1,.936),p(f(Q,y),C,P,0,.943),l.push(k,k+1,k+2,k+2,k+1,k+4,k,k+2,k+3,k+2,k+4,k+3)}function g(Q,y,u,C=0){let E=i()*2*n,P=Z?3:4,L=.51+.238*m(Q[0]*2.61+Q[2]*3.17)+.18*B(Q[0]*4.86-Q[2]*5.12),k=C?[.39,.324,.216]:[.208+.047*L,.243+.103*L,.113],I=C?[.544,.466,.394]:[.398,.446,.232];y*=.73+.13*L;for(let T=0;T<u;T++){let S=E+T*2.4+i()*.695,D=B(S),M=m(S),F=y*(.29+1.077*i()),R=y*(.479+.704*i()),U=f(Q,[D,-.65,M],.073*F),G=i()-.44,N=1.746*(i()-.5),q=.0028+.0181*y*(1+.45*i()),H=.453+F*.204+i()*.539,j=.497+.571*i(),K=c(k,j*.632),V=c(i()<.13?[.445,.343,.191]:I,j),_=J=>f(c(K,1-J),V,J),O=-1;for(let J=0;J<=P;J++){let W=J/P,Y=W*W,X=F*(.386*W+.614*Y),ee=R*W*(1.821-1.148*W)-H*F*Y*W*.727,re=f(U,[X*D-.094*M*R*m(4.76*W+G),ee,X*M+.094*D*R*m(4.76*W+G)]),ae=_(.119+.799*m(W*1.432)*(.81+.3*i())),ie=y*(.92+.172*H)*W;if(J===P){let ge=p(re,ae,ie,0,1.12);l.push(O,O+1,ge)}else{let ge=S+G+N*W,pe=q*(.85+.5*W-1.12*Y),me=[-pe*m(ge),pe*.331*N,pe*B(ge)],ce=p(f(re,me,-1),ae,ie,-1,.753);p(f(re,me),ae,ie,1,1.029),J&&l.push(O,O+1,ce,O+1,ce+1,ce),O=ce}}}}function v(Q,y){let u=i()*n*2,C=c([.18,.261,.096],.824+.465*i()),E=Z?4:6;for(let P=0;P<E;P++){let L=u+P*2.4,k=B(L),I=m(L),T=y*(.673+.642*i()),S=(.404+.704*i())*T,D=T*(.756+i()*.31),M=R=>f(Q,[k*R*D,S*(1-Math.pow(1-1.48*R,2)),I*R*D]),F=Z?5:7;for(let R=0;R<F;R++){let U=R/F,G=(R+.38)/F,N=M(G);s(M(U),M((R+1)/F),.006*T,L+1.47,C,T*U,T*(R+1)/F);for(let q of[-1,1]){let H=.306*T*(.184+m(w(G)*n))*(.69+.343*i()),j=[(k*.097-I*q*H/T)*T,.04*T+q*.018*T,(I*.097+k*q*H/T)*T],K=c([k,.167,I],(.051+.008*(1-G))*T);x(N,j,K,c(C,.735+.28*G+.198*i()),T*G,T*(G+.119))}}}}function w(Q){return Math.pow(Q,.827)}for(let[Q,[y,u,C,E]]of A1.entries()){if(Q>(Z?389:537))break;if(y>29.41||y<10.75||y<15.472&&C>=18.27&&C<29.73&&u<-1.62||y<18.08&&C>5.75&&C<10.4)continue;let P=.496+.236*m(2.84*y+1.76*C)+.211*m(y*.421-2.318*C)+.151*B(12.78*y-C);if(P<.361||!E&&y>20.34)continue;let L=[y,u,C],k=(.091+.381*i())*(.43+P);g(L,k,Z?9:13,P<.55||i()<.163)}function d(Q,y,u,C,E,P,L){let k=Math.hypot(...y),I=Math.hypot(...u),T=c(y,1/k),S=f(u,T,-(T[0]*u[0]+T[1]*u[1]+T[2]*u[2])),D=c(S,I/(Math.hypot(...S)+1e-8)),M=[T[1]*D[2]-T[2]*D[1],T[2]*D[0]-T[0]*D[2],T[0]*D[1]-T[1]*D[0]],F=(N,q,H=0)=>f(f(f(Q,y,N),D,q),M,H+.294*m(N*3.925)-.115*N),R=N=>E+(P-E)*N,U=p(F(.421,0,.09),C,R(.421),0,1.077),G=[[0,0,.62],[.004,-.419,.71],[-.036,-.713,.652],[.162,-.864,.826],[.276,-.722,.867],[.383,-1.018,.912],[.504,-.711,.892],[.601,-.474,.957],[.771,-.406,.898],[1,0,1.11],[.736,.483,1.037],[.565,.496,.976],[.52,.756,.98],[.332,1.013,1.015],[.268,.768,.958],[.182,.904,.917],[.014,.663,.807],[.024,.327,.761]];for(let N=0;N<G.length;N++){let[q,H,j]=G[N],K=H*(.951+.091*m(2.187*N+L));p(F(q,K,(-.238+.077*m(N*3.61+L))*Math.abs(K)),C,R(q),K,j),l.push(U,U+1+N,U+1+(N+1)%G.length)}}function h(Q,y,u,C,E){let P=Math.ceil(y/.075),L=i()*6.28,k=T=>[Q[0]+B(C)*(.079*m(T*12.62+L)*Math.min(1,T*3.817)+T*.147),Q[1]-y*T,Q[2]+m(C)*(.139*m(T*11.14+L)*Math.min(1,T*3.817)+T*.196)],I=c([.228,.277,.098],.762+i()*.62);for(let T=0;T<P;T++){let S=T/P,D=k(S),M=k((T+1)/P);s(D,M,.0033,C,[.171,.128,.084],S*.37,(T+1)/P*.37);let F=C+(T%2*2-1)*.89+.893*i(),R=(.043+.108*i())*E,U=i()<.143?[.425,.343,.166]:I,G=[B(F)*R,-R*(.408+u+.264*i()),m(F)*R],N=[-m(F)*R*.53,R*.162,B(F)*R*.53],q=f(D,G,.167);s(D,q,.0014,F+1.34,U,S*.37,S*.37+.017),d(q,c(G,.872),N,c(U,.843+.198*m(F*7.11+T)),S*.37+.017,.104+S*.438,F+2.7*T)}}for(let Q=0;Q<28;Q++){let y=Q<18?18.687+i()*1.143:23.66+i()*.578;h([14.967,-1.806,y],.357+2.648*i(),.42,1.465,.721+.269*i()),g([14.89,-1.722,y],.171+.199*i(),10)}for(let Q=0;Q<108;Q++){let y=Q<74?17.861:13.607,u=14.905+10.32*i(),C=u>22.561||u<15.42;g([u,-1.922,y+(Q<74?-.104:.098)],.096+.086*i(),7,i()>.701),(Q%4===0||C)&&h([u,-1.921,y],.084+i()*(C?1.977:.771),.096,0,.573+.185*i())}for(let Q=0;Q<28;Q++){let y=19.14+5.063*i(),C=[15.64+i()*.086,-5.632,y];Q%7===0?v(C,.23+i()*.169):g(C,.071+.1*i(),9,Q%3)}for(let[Q,[y,u,C,E]]of Ws.entries()){if(Z&&Q%2===0)continue;let P=[y,u,C],L=.131+i()*.373;E&&Q%6===1?g(P,L*.884,9,Q%3===0):!E&&Q%3===0?h(P,.365+1.136*i(),.292,0,1.246):g(P,L,9,Q%5===0)}for(let Q of[1,-1])for(let y=0;y<236;y++){let u=14.925+10.51*i(),C=.36+.25*B(5.38*u)+.21*m(15.9*u)+.133*m(u*.71);if(i()>.286+C)continue;let E=(Q===1?17.859:13.631)+.011*Q,P=.079+.473*i()*i()*C+.083*C,L=c([.231,.282,.105],.66+i()*.767),k=[u,-1.897,E],I=Math.ceil(P/.061);for(let T=1;T<=I;T++){let S=T/I,D=[k[0]+(i()-.5)*.089,-1.89-P*S,E+(.009+S*.023)*Q];s(k,D,.0082,.03,L,S*.069,S*.098);let M=.034+.04*i();for(let F of[-1,1])x(D,[F*M*1.41,-.021-i()*.046,.047*Q],[.386*M*F,M*.633,.023*Q],c(L,.785+.372*i()),S*.098,S*.153);k=D}}for(let Q=0;Q<23;Q++){let y=19.1+i()*.939;h([15.032,-1.847,y],.286+1.632*i(),.21,1.297,.951+.56*i())}for(let[Q,[y,u,C,E]]of js.entries()){let P=[y,u,C];E===1?g(P,.226+i()*.264,11):E===2&&Q%3!==1?(h(P,.374+i()*.816,.218,1.47,.693+.273*i()),g(P,.113+i()*.093,8,Q%5===1)):g(P,.125+i()*.249,Z?7:12,Q%6===2)}for(let[Q,[y,u,C,E,P,L,k]]of Vs.entries()){let I=[y-.01*P,u,C-.01*k];if(L>.58?g(I,E,Z?13:18,Q%6===3):L>.462&&g(I,E*.59,Z?6:9,Q%5===1),(Q%4===1||L<.456&&Q%3===2)&&u>-5.2){let T=Math.atan2(k,P);h(I,.212+.66*i(),.128,T,.687+.259*i())}}let A=new to.BufferGeometry;for(let[Q,y,u]of[["position",t,3],["dye",o,3],["arm",a,2]])A.setAttribute(Q,new to.Float32BufferAttribute(y,u));A.setIndex(l),A.computeVertexNormals(),A.computeBoundingSphere(),A.boundingSphere.radius+=1;let b=se({vertexShader:Ti,fragmentShader:Li,uniforms:e,side:to.DoubleSide}),z=new to.Mesh(A,b);return z.name="R_LivingBank",z}import*as Ie from"./lib/three.module.min.js";import*as Pt from"./lib/three.module.min.js";var Ii=`
uniform float clock,age5,storm,day,flash,beam;
uniform vec3 head,dir,lamp;
${Zt}
attribute vec4 roll,section;
attribute vec3 p0,p1,p2,p3,p4,p5,p6,p7,p8;
varying vec3 tint;
varying vec2 mark;
vec3 rotate6(vec3 p,vec3 axis,float angle){
 float cs=cos(angle);
 return p*cs+cross(axis,p)*sin(angle)+axis*dot(axis,p)*(1.-cs);
}
vec3 onLane(float a){
 float p=8.*a;
 if(p<2.)return p<1.?mix(p0,p1,p):mix(p1,p2,p-1.);
 if(p<4.)return p<3.?mix(p2,p3,p-2.):mix(p3,p4,p-3.);
 if(p<6.)return p<5.?mix(p4,p5,p-4.):mix(p5,p6,p-5.);
 return p<7.?mix(p6,p7,p-6.):mix(p7,p8,p-7.);
}
void main(){
 float start=age5-roll.x;
 float cadence=roll.y;
 float n=floor(start/cadence);
 float dt=mod(start,cadence);
 float seed=section.w;
 float whirl=sin(n*4.873+seed*18.39);
 float span=roll.z*(1.+.162*whirl);
 tint=vec3(.0);
 mark=vec2(.0);
 if(start<0.||dt>span||abs(head.z-p4.z)>34.||abs(head.x-p4.x)>28.){
   gl_Position=vec4(2.,2.,2.,1.);return;
 }
 float t=dt/span;
 float along=(.58*t+.42*t*t);
 vec3 root=onLane(along);
 float kind=roll.w;
 float strip=step(.85,kind),twig=step(.48,kind)-strip,metal=step(.947,kind);
 float bounces=2.+floor(1.9*seed)+twig;
 float pulse=fract(bounces*t);
 float bounce=4.*pulse*(1.-pulse);
 float weight=.45+.176*whirl+.244*seed;
 float skip=weight*bounce*(.35+.301*t+.22*sin(8.1*t))*(1.-.38*metal);
 // A fraction of the small fragments are drawn into the upward current.
 float suction=step(.437,sin(n*13.74+seed*37.));
 float lift=pow(max(.0,(t-.491)*1.965),2.);
 float h=skip+lift*suction*(3.66+1.55*whirl);
 root.y+=h+.014;
 root.z+=.316*h*whirl;
 root.x-=.612*h;
 float d=length(root-head);
 if(d>30.||d<.23){gl_Position=vec4(2.,2.,2.,1.);return;}
 float fade=(1.-smoothstep(.78,.993,t))*smoothstep(.003,.116,t);
 fade*=smoothstep(.23,.69,d)*(1.-smoothstep(15.,30.,d));
 vec3 v=position;
 float u=v.x;
 float w=1.-abs(u);
 float flap=sin(clock*21.3+10.131*seed+u*1.4);
 float s=section.y*mix(.291+.812*pow(w,.53),.903+.097*sin(u*2.71),strip);
 float y=.34*w-.387+v.y*.354+.391*abs(v.y)+.219*flap*w*(1.-metal);
 vec3 q=vec3(u*section.x,y*section.z,v.y*s+section.y*u*u*.262);
 vec3 a=normalize(vec3(.271+seed,.11+seed*.13,.643-whirl*.264));
 float spin=dt*(8.2+5.71*seed+3.64*whirl);
 float angle=spin*smoothstep(.001,.081,h);
 vec3 up=normalize(vec3(.02,.994,.037));
 float yaw=seed*13.78+dt*(5.17+6.899*seed);
 q=rotate6(rotate6(q,a,angle),up,yaw);
 vec3 nn=normalize(vec3(-.38*u,1.,-.6*v.y));
 nn=rotate6(rotate6(nn,a,angle),up,yaw);
 q.y=max(q.y,-.008-h);
 vec3 p=root+fade*q;
 vec3 D=normalize(head-p);
 nn*=sign(dot(nn,D));
 vec3 amber=mix(vec3(.286,.161,.081),vec3(.624,.464,.278),seed);
 vec3 colour=mix(amber,vec3(.211,.224,.116),step(.38,kind)*(1.-step(.48,kind)));
 colour=mix(colour,vec3(.119,.097,.079),twig);
 colour=mix(colour,mix(vec3(.253,.172,.099),vec3(.376,.39,.404),metal),strip);
 float rim=.5+.5*nn.y;
 vec3 hemi=mix(vec3(.482,.553,.608),vec3(.173,.222,.272),storm);
 vec3 fill=hemi*(.41+.732*rim)+day*.33+flash*.72+incident6(p,nn)*storm;
 vec3 glare=vec3(.0);
 if(beam>.1){
    vec3 r=p-lamp;
    float spot=smoothstep(.877,.984,dot(dir,normalize(r)))/(1.+.145*dot(r,r));
    fill+=spot*vec3(1.05,1.,.84);
    glare+=.351*metal*spot*pow(max(.0,dot(D,reflect(normalize(r),nn))),9.);
 }
 vec3 steel=vec3(.091,.131,.174)*smoothstep(.25,.91,reflect(-D,nn).y)*metal;
 vec3 c=colour*fill*(.565+.446*w)+steel+glare;
 tint=mix(vec3(.079,.109,.136)+.211*flash,c,exp(-.024*d));
 mark=vec2(u,v.y);
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;function Ys(e,t,o){let a=new Pt.InstancedBufferGeometry,l=[],r=[];for(let x=0;x<5;x++)for(let g=0;g<3;g++){if(l.push(x*.5-1,g-1,0),!x||!g)continue;let v=x*3+g;r.push(v-4,v-3,v-1,v-1,v-3,v)}a.setAttribute("position",new Pt.Float32BufferAttribute(l,3)),a.setIndex(r);let i=Array.from({length:9},()=>[]),m=[],B=[],n=19635,f=()=>(n=Math.imul(n,1664525)+1013904223>>>0)/4294967296;for(let x=0;x<(Z?278:445);x++){let g=-4+f()*131,v=f(),w=f()-.5,h=.33+1.731*Math.max(-1,Math.min(1,(52-g)/26))+1.73*w,A=2.617+f()*.448,b=A+2.238+f()*.521,z=[];for(let y=0;y<9;y++){let u=y/8,C=Math.sin(u*Math.PI),E=g+u*h+.481*C*w,P=o(E)+A-b*u;z.push([P,t(E,P),-E])}if(!z.every(([y,u,C])=>Number.isFinite(y+u+C)))continue;z.forEach((y,u)=>i[u].push(...y));let Q=f();m.push(3.049+.039*Math.abs(g-51)+f()*10.57,5.47+8.43*f(),.961+f()*1.54,v),v>.947?B.push(.066+.107*Q,.021+.025*f(),.017,Q):v>.85?B.push(.038+.073*Q,.009+.017*f(),.009,Q):v>.48?B.push(.043+.118*Q,.002+.005*f(),.008,Q):B.push(.026+.044*Q,.011+.022*f(),.011,Q)}let c=(x,g,v)=>a.setAttribute(x,new Pt.InstancedBufferAttribute(new Float32Array(g),v));c("section",B,4),c("roll",m,4),i.forEach((x,g)=>c("p"+g,x,3)),a.instanceCount=m.length/4;let p=se({uniforms:e,side:Pt.DoubleSide,vertexShader:Ii,fragmentShader:`
   varying vec3 tint;varying vec2 mark;
   void main(){
     float fold=1.-smoothstep(.01,.105,abs(mark.y+.01*sin(mark.x*13.)));
     gl_FragColor=vec4(tint*(.937+.142*fold+.064*mark.y),1.);
   }`}),s=new Pt.Mesh(a,p);return s.name="ShoulderLitter",s.frustumCulled=!1,s}import*as he from"./lib/three.module.min.js";var Tt=he.Vector3,{sin:yo,cos:Qa,PI:Aa,exp:Di,abs:Si,min:ya,max:Fi}=Math;function _s(e,t,o){let a=ya(1,Fi(0,(o-e)/(t-e)));return a*a*(3-2*a)}function Xs(e){return()=>(e=Math.imul(1664525,e)+1013904223>>>0)/4294967296}function Ri(e,t,o){let[a,l]=xt[e.i],r=[];for(let i of[!0,!1]){let c=function(g,v,w,d){let h=new Tt().crossVectors(new Tt().subVectors(v,g),new Tt().subVectors(w,g)).normalize(),A=(.72+.28*Si(h.y))*d*n;for(let b of[g,v,w])m.push(b.x,b.y,b.z),B.push(A)},m=[],B=[],n=i?.917:.748,f=i?1:-1,p=new Tt(l,e.hinge-f*.006,-a);for(let g=0;g<31;g++){let d=function(y,u,C){let E=v+y/31*Aa*2;return new Tt(l+Qa(E)*C,e.hinge+f*u,-a+yo(E)*C)},v=2*Aa*g/31,w=(.078+.413*o()**2)*(.732+.268*yo(v)),h=d(0,-.006,.119),A=d(1,-.006,.119),b=d(.45,.017,.039),z=d(.24+.56*o(),w,.094+.102*o()),Q=d(.3,.008,.052);c(h,A,p,.516+.267*o()),!(g%2===+i&&o()>.46)&&(c(h,A,z,.721+.278*o()),c(A,b,z,.547),c(Q,h,z,.768))}let s=new he.BufferGeometry;s.setAttribute("position",new he.Float32BufferAttribute(m,3)),s.setAttribute("torn",new he.Float32BufferAttribute(B,1));let x=new he.Mesh(s,se({side:he.DoubleSide,uniforms:t,vertexShader:`
    attribute float torn;varying float stain;varying vec3 local6,point6;
    void main(){local6=position;stain=torn;point6=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(point6,1.);}
   `,fragmentShader:`
    uniform float flash,day,beam;uniform vec3 lamp,dir;
    uniform sampler2D mist;
    varying float stain;varying vec3 local6,point6;
    void main(){
      vec2 g=vec2(local6.x*2.041+local6.z*4.631,.61*local6.y);
      vec3 dirt=texture2D(mist,g).rgb;
      vec3 c=mix(vec3(.162,.074,.038),vec3(.734,.544,.305),dirt.g);
      vec3 h=point6-lamp;float t=beam*smoothstep(.83,.99,dot(dir,normalize(h)))/(1.+.137*dot(h,h));
      float d=length(point6-cameraPosition);
      gl_FragColor=vec4(mix(vec3(.083,.112,.149),c*stain*(.351+day+.87*flash+.981*t),exp(-.021*d)),1.);
    }`}));x.matrixAutoUpdate=!1,x.matrix=qt[i?e.i:e.bone],x.name="Splinter",r.push(x)}return r}function Ni(e,t,o,a,l){let i=new Float32Array(15328),m=new Float32Array(958*16),B=new Float32Array(958*16),n=new Tt,f=new he.BufferGeometry,c=(w,d,h)=>f.setAttribute(w,new he.BufferAttribute(d,h)),p=new Float32Array(958*12),s=new Uint16Array(958*6);for(let w=0;w<958;w++){let d=4*w;p.set([1,0,0,-1,0,0,1,1,0,-1,1,0],12*w),s.set([d,d+1,d+2,d+1,d+2,d+3],6*w)}c("position",p,3),c("source",i,4),c("flight",B,4),c("heat",m,4),f.setIndex(new he.BufferAttribute(s,1)),f.setDrawRange(0,0);let x=se({uniforms:t,side:he.DoubleSide,depthWrite:!1,transparent:!0,blending:he.AdditiveBlending,vertexShader:`
   attribute vec4 source,flight,heat;
   uniform float age5;
   varying vec3 hot;
   varying vec2 point6;
   void main(){
     float age=age5-source.w;
     if(age<.0||age>flight.w+.056){gl_Position=vec4(2.,2.,2.,1.);return;}
     float t=clamp(age-position.y*heat.x,.0,flight.w);
     float burn=1.-smoothstep(flight.w-.146,flight.w+.025,age);
     vec3 p=source.xyz+t*(flight.xyz+t*vec3(-1.13,-4.904,.34));
     vec3 speed=flight.xyz+vec3(-2.26,-9.808,.68)*t;
     vec3 V=cameraPosition-p;
     float d=length(V);
     vec3 side=normalize(cross(V,speed)+vec3(.0001,.0,.0001));
     p+=side*position.x*heat.y*(1.-.72*position.y)*clamp(.674+d*.086,1.,5.);
     point6=position.xy;
     vec3 ember=mix(vec3(1.,.239,.034),vec3(1.,.692,.241),heat.z);
     hot=mix(ember,vec3(.72,.916,1.),(1.-smoothstep(.03,.26,age))*heat.w);
     hot*=burn*(.681+1.341*heat.z)*exp(-.022*d);
     gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
   }`,fragmentShader:`
   varying vec3 hot;varying vec2 point6;
   void main(){
     float r=1.-abs(point6.x);
     gl_FragColor=vec4(hot,r*r*(1.-point6.y*.813));
   }`}),g=new he.Mesh(f,x);g.frustumCulled=!1,g.name="BurningCopper",g.renderOrder=14;function*v(w){let d=Xs(189153+457*l),h=0,A=0;f.setDrawRange(0,0);let b=99;function z(Q,y,u,C,E,P,L,k,I,T){let S=.006+.023*d(),D=.13+.87*d();for(let M=0;M<4;M++){let F=h*16+M*4;i[F]=Q,i[F+1]=y,i[F+2]=u,i[F+3]=C,B[F]=E,B[F+1]=P,B[F+2]=L,B[F+3]=k,m[F]=S,m[F+1]=I,m[F+2]=D,m[F+3]=T}h++}for(let[Q,y,u,C]of[[181,.047,.253,1],[68,.517,.18,.715],[132,.968,.24,.813],[54,1.787,.38,.56],[44,2.837,.239,.56]])for(let E=0;E<Q*(Z?.64:1);E++){++A>10&&(A=1,yield);let P=e.release+y+d()**1.51*u;so(P,P+w);let{x:L,y:k,z:I}=p1(e.i,e.feed,n),T=d()*2*Aa,S=.04+d()*d()*3.81,D=S*Qa(T)-.87-d()*.923,M=S*yo(T),F=(d()-.291)*3.432,R=E%12===0&&y<1.1;if(R){let H=.695+.526*d();D=(a.x-L+.181*d()-.095)/H+1.13*H,M=(a.z-I+.15*d()-.075)/H-.34*H,F=(a.y-k)/H+4.904*H}let U=H=>k+(F-4.904*H)*H-o(-I-(M+.34*H)*H,L+(D-1.13*H)*H),G=.073;for(;G<2.34&&U(G)>0;)G+=.079;let N=G-.079;for(let H=0;H<6;H++){let j=(N+G)*.5;U(j)>0?N=j:G=j}let q=R?G:ya(G,.186+1.51*d());if(z(L,k,I,P,D,F,M,q,.0031+.0062*d(),C),q>=G-.003){let H=L+(D-1.13*G)*G,j=k+(F-4.904*G)*G,K=I+(M+.34*G)*G;if(R&&Math.hypot(H-a.x,K-a.z)<.353&&(b=ya(b,P+G)),d()>.45){let V=.583+.553*d(),_=.092+.074*d(),O=D*.177,J=M*.177,W=ee=>j+.021+(V-4.904*ee)*ee-o(-K-(J+.34*ee)*ee,H+(O-1.13*ee)*ee),Y=0,X=_;for(let ee=1;ee<=4;ee++){if(W(ee*_*.25)<.005){X=ee*_*.25;for(let re=0;re<6;re++){let ae=.5*(Y+X);W(ae)>.005?Y=ae:X=ae}break}Y=ee*_*.25}Y>.026&&z(H,j+.021,K,P+G,O,V,J,Y,.0036,0)}}}if(h>958)throw Error("Spark count exceeds preallocated capacity");for(let Q of["source","flight","heat"])f.attributes[Q].needsUpdate=!0;return f.setDrawRange(0,h*6),b<97?b:e.release+1.34}return{mesh:g,build:v}}function Gi(e){let t=new he.BufferGeometry,o=[],a=[];for(let f=0;f<=23;f++){let c=2*f,p=f/23;o.push(p,-1,0,p,1,0),f&&a.push(c-2,c-1,c,c-1,c,c+1)}t.setAttribute("position",new he.Float32BufferAttribute(o,3)),t.setIndex(a);let l=new Tt,r=new Tt,i={value:0},m={value:0},B=se({uniforms:{source:{value:l},target:{value:r},gain:i,phase:m},transparent:!0,depthWrite:!1,side:he.DoubleSide,blending:he.AdditiveBlending,vertexShader:`
    uniform vec3 source,target;
    uniform float gain,phase;
    varying float centre;
    void main(){
      float t=position.x;float pr=floor(phase*27.);
      float n=t*71.951+pr*1.163;
      vec3 shift=vec3(sin(n),cos(n*8.34),sin(n*7.263))*vec3(.119,.145,.152);
      shift.y+=.22*sin(pr*.19)+.17;
      vec3 centreLine=mix(source,target,t)+shift*sin(3.14159*t);
      vec3 eye=cameraPosition-centreLine;
      vec3 side=normalize(cross(eye,target-source));
      vec3 v=centreLine+side*position.y*(.011+.028*gain+.0021*length(eye));
      centre=position.y;
      gl_Position=projectionMatrix*viewMatrix*vec4(v,1.);
    }`,fragmentShader:`
    uniform float gain;varying float centre;
    void main(){
      float k=abs(centre),w=pow(1.-clamp(k,.0,1.),2.28);
      vec3 c=mix(vec3(.236,.546,1.57),vec3(1.371,1.518,1.6),1.-smoothstep(.032,.179,k));
      gl_FragColor=vec4(c,w*gain*2.);
    }`}),n=new he.Mesh(t,B);return n.name="RelayArc",n.frustumCulled=!1,n.renderOrder=15,{mesh:n,update(f,c){return n.visible=c>.057,i.value=c,m.value=f,p1(e.i,e.feed,l),p1(e.i,1,r),r.y-=.369,l}}}function Ui(e,t,o){let a={value:0},l={value:0},r=new he.Vector2((o(-e.z,e.x+.23)-o(-e.z,e.x-.23))/.46,(o(-e.z-.23,e.x)-o(-e.z+.23,e.x))/.46),i=se({defines:{N:Z?15:25},uniforms:{mist:t.mist,base6:{value:e},gradient:{value:r},amount:a,time6:l,flash:t.flash},transparent:!0,depthWrite:!1,side:he.BackSide,vertexShader:`varying vec3 entrance;
    void main(){entrance=(modelMatrix*vec4(position,1.)).xyz;
      gl_Position=projectionMatrix*viewMatrix*vec4(entrance,1.);}`,fragmentShader:`
    varying vec3 entrance;
    uniform mat4 projectionMatrix;
    uniform sampler2D mist;
    uniform vec3 base6;
    uniform vec2 gradient;
    uniform float amount,time6,flash;
    void main(){
      vec3 V=normalize(entrance-cameraPosition);
      vec3 eye=cameraPosition-base6;
      vec3 lo=vec3(-2.01,-.159,-.664),hi=vec3(.566,2.069,.897);
      vec3 safe6=sign(V)/max(abs(V),vec3(.000001));
      vec3 t0=(lo-eye)*safe6,t1=(hi-eye)*safe6;
      vec3 near0=min(t0,t1),far0=max(t0,t1);
      float a=max(.0,max(near0.x,max(near0.y,near0.z)));
      float b=min(far0.x,min(far0.y,far0.z));
      if(b<=a)discard;
      float t=time6;
      vec3 sum=vec3(.0);
      float od=.0,dt=(b-a)/float(N),depthMoment=0.;
      for(int i=0;i<N;i++){
         float rayT=a+(float(i)+.471)*dt;
         vec3 q=eye+rayT*V;
         q.y-=dot(q.xz,gradient);
         if(q.y<-.018)continue;
         float y=max(q.y,.0);
         vec2 centre=vec2(-.792*y-.128*sin(.73*t+2.*y)*y,.169*y+.079*y*cos(t*.96+1.85*y));
         vec2 d=q.xz-centre;
         float radial=length(d);
         if(radial>.41+.367*y)continue;
         vec2 st=vec2(dot(q.xz,vec2(.629,.181))+.141*t,dot(q.yz,vec2(.484,.379))-.369*t);
         vec3 billow=texture2D(mist,st).rgb;
         vec3 detail6=texture2D(mist,q.zy*vec2(1.284,.781)-vec2(.11,.919)*t+.173*billow.rb+.31*d.x).rgb;
         float cloud=smoothstep(.296,.781,.576*billow.r+.46*detail6.g);
         float soot=(1.-smoothstep(.03,.196+y*.336,radial))*cloud*smoothstep(.107,.381,y)*(1.-smoothstep(.87,2.07,y));
         float charge=1.-smoothstep(.139,.741*amount+.163,y);
         vec2 tongue=d+.079*(billow.gb-.52)+.113*(detail6.rb-.48);
         float a0=length(tongue*vec2(.919,1.17))+.258*y;
         float b0=length((tongue-vec2(.137,.093))*vec2(.846,1.11))+.46*y;
         float shell=min(a0,b0+.074)+.174*(.58-detail6.g)+.064*(.449-billow.b);
         float flare=smoothstep(.061,.241,.308-shell)*charge*amount;
         float ember=exp(-20.*abs(y)-19.*dot(q.xz,q.xz))*(.718+detail6.g*.617);
         float glow=amount*(flare*3.08+ember);
         float depth=1.-exp(-dt*(soot*1.634+glow*6.243));
         vec3 flame=mix(vec3(1.55,.266,.018),vec3(1.833,1.26,.438),smoothstep(.781,1.984,glow));
         vec3 smoke=vec3(.174,.184,.19)*(.701+.913*billow.g+flash)+vec3(.376,.095,.024)*charge*amount;
         sum+=depth*(1.-od)*mix(smoke,flame,smoothstep(.009,.479,glow));
         depthMoment+=depth*(1.-od)*rayT;
         od+=depth*(1.-od);
      }
      if(od<.002)discard;
      // A box-front depth would let the entire fire shine through the
      // crash barrier. Test the optical centre in each eye's projection.
      vec4 projected=projectionMatrix*viewMatrix*vec4(cameraPosition+V*(depthMoment/od),1.);
      gl_FragDepth=clamp(.5+.5*projected.z/projected.w,0.,1.);
      vec3 body=mix(vec3(.099,.119,.143),sum/od,exp(-.014*a));
      gl_FragColor=vec4(body,od*smoothstep(.0,.18,amount));
    }`}),m=new he.Mesh(new he.BoxGeometry(2.576,2.228,1.561),i);return m.name="WindblownSmoke",m.renderOrder=12,m.position.copy(e).add(new Tt(-.722,.955,.1165)),{mesh:m,update(B,n){a.value=n,l.value=B,m.visible=n>.025&&m.position.distanceToSquared(t.head.value)<3600}}}function Zs(e,t,o){let a=new he.Group;a.name="Breakers";let l=Xs(114905),r=Ht.map((m,B)=>{let n=B===0?75.73:29.247,f=o(n)+(B===0?3.815:3.783),c=new Tt(f,t(n,f)+.017,-n),p=Ui(c,e,t),s=Ni(m,e,t,c,B),x=Gi(m),g=Ri(m,e,l);return a.add(...g,p.mesh,s.mesh,x.mesh),{f:m,hot:p,burst:s,arc:x,foot:c,fibres:g,ignition:0,started:!1}});function i(m,B){for(let n=0;n<r.length;n++){let f=r[n],{f:c,hot:p,burst:s,arc:x,foot:g,fibres:v}=f,w=m-c.release;if(m<=0&&(f.started=!1,f.plan=null),m>1.81+n*2.6&&!f.started){f.plan??(f.plan=s.build(B-m));let y;do y=f.plan.next();while(!y.done&&w>=-.1);y.done&&(f.ignition=y.value,f.started=!0,f.plan=null),so(m,B)}for(let y of v)y.visible=w>.183,y.matrixWorldNeedsUpdate=!0;s.mesh.visible=w>=0&&w<5.58;let d=(y,u)=>Di(-(((w-y)/u)**2)),A=(d(.114,.077)+.681*d(.273,.068)+.443*d(.56,.132)+.742*d(1.09,.143)+.311*d(1.94,.202)+.376*d(2.946,.174))*(.816+.156*yo(63.9*w+n)),b=x.update(w,A);X1[n].set(b.x,b.y,b.z,A);let z=m-f.ignition,Q=f.started?_s(0,.776,z)*(1-_s(17.69,51,z))*(.841+.116*yo(21.71*w)+.091*Qa(15.43*w+.78)+.082*yo(5.2*w+n)):0;p.update(z,Q),_1[n].set(g.x,g.y+.277,g.z,.917*Q)}}return{root:a,records:r,tick:i}}import*as ze from"./lib/three.module.min.js";var qi=`
#define SIMPLE_PCF
${et}
${Oe}
uniform float clock,seconds5,flash,storm,beam;
uniform vec3 head,lamp,dir;
attribute vec4 albedo;
varying vec3 surface;
varying vec3 radiance;
void main(){
 vec3 p=position,n=normal;
 #ifdef CULM
 float h=albedo.a;
 vec3 gust=fieldWind(position.xz,clock,seconds5);
 p.xz+=vec2(.069,.136)*gust.xy*h*h;
 p.x+=.025*h*h*sin(clock*3.47+p.z*.99);
 p.y-=h*h*.084*min(1.,length(gust.xy));
 #endif
 surface=position;
 vec3 v=head-p;
 float d=length(v);
 float shade=pcfSun(p,n)*day;
 vec3 sky=mix(vec3(.494,.546,.599),vec3(.129,.167,.203),storm);
 float cosine=dot(n,solar);
 #ifdef CULM
 cosine=.55+.316*cosine;
 #endif
 vec3 color=albedo.rgb*(sky*(.72+.29*n.y)+.615*flash+vec3(1.124,.956,.817)*shade*sqrt(max(0.,cosine)));
 #ifndef CULM
 float sheen=.027+.115*pow(1.-clamp(dot(n,normalize(v)),0.,1.),3.);
 color+=albedo.a*sheen*vec3(.49,.595,.73)*(.41+.59*day);
 #endif
 if(beam>.5){
  vec3 q=p-lamp;
  float w=smoothstep(.878,.983,dot(normalize(q),dir))/(1.+.079*dot(q,q));
  color+=albedo.rgb*w*vec3(1.24,1.17,1.03);
 }
 radiance=mix(mix(vec3(.467,.514,.548),vec3(.113,.147,.171),storm),color,exp(-d*mix(.0028,.024,storm)));
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`,Hi=`
uniform sampler2D aggregate,mist,mineral6;
uniform float storm;
varying vec3 surface,radiance;
void main(){
 vec3 c=radiance;
 #ifndef CULM
 vec2 cut=vec2(surface.z+.37*surface.x,surface.y-.28*surface.x+.063*surface.z);
 vec3 grain=texture2D(mist,cut*vec2(2.6,7.3)).rgb;
 vec3 chip=texture2D(aggregate,cut*1.14+grain.br*.003).rgb;
 float lamina=smoothstep(.517,.684,grain.g+.19*(grain.b-.52));
 float seam=smoothstep(.218,.267,grain.r+.191*grain.g);
 vec3 bed6=texture2D(mineral6,cut*.626+grain.gb*.024).rgb;
 vec3 geode6=texture2D(mineral6,vec2(cut.y,-cut.x)*2.754).rgb;
 float crack6=1.-smoothstep(.13,.238,bed6.g+.19*grain.r);
 float humus6=smoothstep(.613,.812,grain.g*.411+geode6.g+.114*bed6.r);
 vec3 body6=mix(vec3(dot(bed6,vec3(.23,.65,.12))),bed6,.733);
 c*=clamp(vec3(.249)+body6*1.069+geode6*.828+chip*.462,vec3(.387),vec3(1.367))*(.781+.428*grain.g+.181*lamina)*(.741+.259*seam);
 c*=mix(vec3(1.),vec3(.664,.804,.413),humus6)*(1.-.259*crack6-.156*storm);
 #endif
 gl_FragColor=vec4(c,1.);
}`;function $s(e,t,o,a,l){let r=new ze.Group,i=[],m=[],B=[],n=[],f=new Uint8Array(512*256*2),c=new Float32Array(512),p=E=>(E=Math.max(0,Math.min(1,E)),E*E*(3-2*E));for(let E=0;E<512;E++){let P=24+(E+.5)/32,L=c[E]=o(P),k=p((P-25.2)*.53)*p((39.32-P)*.42);for(let I=0;I<256;I++){let T=L+11-(I+.5)/32,S=k*p((T-3.483)*3.95)*p((4.865-T)*2.534),D=(E+I*512)*2;f[D]=255,f[D+1]=Math.round(S*255)}}function s(E,P,L,k,I){let T=(E-24)*32-.5,S=Math.round(T),D=Math.ceil(32*L);for(let M=Math.max(0,S-D);M<Math.min(512,S+1+D);M++){let F=(c[M]+11-P)*32-.5,R=((M-T)/(L*32))**2;for(let U=Math.max(0,Math.floor(F-k*32));U<Math.min(256,F+k*32+1);U++){let G=((U-F)/(k*32))**2,N=p(1-R-G),q=(M+U*512)*2;f[q]=Math.max(69,Math.round(f[q]*(1-I*N)))}}}let x=420681758,g=()=>(x=Math.imul(1664525,x)+1013904223>>>0)/4294967296,{sin:v,cos:w,PI:d}=Math,h=ze.Vector3;function A(E,P){let L=o(E)-P;return new h(L,t(E,L),-E)}function b(E,P,L,k,I=0){let T=i.length/3;return i.push(E.x,E.y,E.z),m.push(P.x,P.y,P.z),B.push(k[0]*L,k[1]*L,k[2]*L,I),T}function z(E){let P=new ze.BufferGeometry;for(let[I,T,S]of[["position",i,3],["normal",m,3],["albedo",B,4]])P.setAttribute(I,new ze.Float32BufferAttribute(T,S));P.setIndex(n.slice()),P.computeBoundingSphere(),P.boundingSphere.radius+=.35;let L=se({defines:E?{CULM:1}:{},uniforms:{...e,aggregate:{value:a.earth},mineral6:{value:a.plinth||a.stone}},vertexShader:qi,fragmentShader:Hi,side:ze.DoubleSide}),k=new ze.Mesh(P,L);k.name=E?"Sheaves":"Slate",r.add(k),E||l.add(k,!0),i.length=m.length=B.length=n.length=0}function Q(E,P,L,k,I,T){let S=A(E,P);s(E,P-.019,L*1.65+.032,k*.98+.063,.661);let D=S.x,M=new h(t(E,D-.013)-t(E,D+.013),.026,t(E+.013,D)-t(E-.013,D)).normalize(),F=new h(0,T,-1);F.addScaledVector(M,-M.dot(F)).normalize();let R=new h().crossVectors(M,F).normalize(),U=[[.172,.159,.136],[.227,.214,.191],[.168,.168,.156],[.223,.194,.149],[.172,.178,.132]][Math.floor(g()*5)],G=.694+g()*.346,N=[],q=L>.14?8:6,H=[];for(let O=0;O<q;O++){let J=(O+g()*.52)*d*2/q,W=ee=>Math.sign(ee)*Math.abs(ee)**.65,Y=W(w(J))*(.74+.352*g()),X=W(v(J))*(.694+.431*g());H.push([Y,X])}let j=(g()-.5)*.37,K=(g()-.5)*.287;for(let O=0;O<3;O++){let J=[];for(let[W,Y]of H){let X=[1.032,.856,.473][O]*(.903+g()*.189),ee=[-1.28,.218,.774][O]+g()*.183,re=S.clone().addScaledVector(R,k*(X*Y+ee*K)).addScaledVector(F,L*(X*W+j*ee)).addScaledVector(M,I*ee),ae=t(-re.z,re.x);O?re.y=Math.max(ae-.024,Math.min(re.y,ae+.342)):re.y=Math.min(ae-.048,re.y),J.push(re)}N.push(J)}function V(O,J,W,Y){let X=new h().crossVectors(new h().subVectors(J,O),new h().subVectors(W,O)).normalize();X.dot(M)<0&&X.negate(),X.lerp(M,.197).normalize();let ee=G*(.935+g()*.097),re=i.length/3;for(let ae of[O,J,W]){let ie=Math.min(1,Math.max(.284,.397+(ae.y-t(-ae.z,ae.x))*20.58)),ge=Math.min(.529,Math.max(0,X.y-.49))*(.246+.243*w(ae.z*19.47+ae.x*16.31)),pe=U.map((me,ce)=>me*(1-ge)+ge*[.182,.196,.071][ce]);b(ae,X,ie*ee*Y,pe,.64*ie)}n.push(re,re+1,re+2)}let _=S.clone().addScaledVector(M,I*(.983+g()*.337));for(let O=0;O<q;O++){let J=(O+1)%q;for(let W=0;W<2;W++){let Y=N[W],X=N[W+1];V(Y[O],Y[J],X[O],W?.87:.657),V(X[O],Y[J],X[J],W?.904:.768)}V(N[2][O],N[2][J],_,1)}}function y(E,P,L,k,I,T,S){let D=1+Math.ceil(L/.056),M=9,F=i.length/3,R=.895+g()*.216,U=g(),G=[.18+.07*U,.175+.04*U,.168+.021*U],N=[];for(let q=0;q<=D;q++){let H=q/D,j=E+L*(H-.5),K=S+H*5.91,V=T*(j-E)+.031*w(K*1.831)+.018*v(3.31*K),_=k*(.8+.144*v(1.81*K)+.161*w(K*.593))*(.31+.69*Math.pow(Math.max(0,v(d*H)),.38)),O=P+V,J=I*p(Math.min(H,1-H)*6.1)*(.97+.22*v(1.97*K)+.077*w(K*5.29));s(j,O,Math.min(.271,L*.22),_*1.37+.017,.099);let W=[];for(let Y=0;Y<=M;Y++){let X=Y/M,ee=X*2-1,re=L*.031*v(S*3+.31*K+X*3)+.009*v(19*K+.6*Y),ae=O+ee*_,ie=A(j+re,ae),ge=[0,.197,.681,.842,.813,.99,.806,.718,.326,0][Y],pe=J*(ge+(.113*g()-.06)-.083*w(K*4.6+X*1.92)),ce=q===0||q===D||Y===0||Y===M?.09:Math.max(-.016,.019*v(K*4.191+X*3.57));ie.x+=pe*.812-ce,ie.y+=pe*.461-ce*.91,W.push(ie)}N.push(W)}for(let q=0;q<=D;q++)for(let H=0;H<=M;H++){let j=N[q],K=j[H],V=N[Math.min(q+1,D)][H].clone().sub(N[Math.max(q-1,0)][H]),_=j[Math.min(H+1,M)].clone().sub(j[Math.max(0,H-1)]),O=new h().crossVectors(V,_).normalize();O.x+.46*O.y<0&&O.negate();let J=q===0||q===D||H===0||H===M,W=J?.273:(.796+.205*v(Math.PI*H/M))*(.913+.18*g());if(b(K,O,W*R,G,J?.1:.672),!q||!H)continue;let Y=F+q*(M+1)+H,X=Y-M-1;n.push(X-1,X,Y,Y,Y-1,X-1)}}let u=[[26.891,4.163,1.09,.201,.157,-.112],[28.644,3.993,1.81,.176,.148,.092],[29.048,4.172,1.12,.167,.11,.068],[30.397,4.071,.79,.162,.142,.173],[32.189,3.879,2.15,.137,.113,-.087],[32.718,4.146,1.71,.283,.226,-.142],[33.161,4.327,1.16,.154,.129,-.087],[34.59,4.17,.72,.159,.162,.113],[35.93,4.139,1.12,.236,.141,.167],[37.51,4.01,1.23,.173,.131,-.035]];for(let[E,P,L,k,I,T]of u){y(E,P,L,k,I,T,g()*6.28);for(let S=0;S<24;S++){let D=(g()-.5)*L*1.17,M=T*D+(g()-.643)*k*2.56,F=.015+g()**2*.131;Q(E+D,P+M,F,F*(.347+.62*g()),Math.min(.093,F*(.211+g()*.352)),T+.41*(g()-.5))}}z(!1);for(let E=0;E<353;E++){let P=25.83+g()*12.02,L=E%2?4.39+.15*v(P*4.6)+g()*.182:3.673+g()*.723,k=.87+.181*v(5.1*P)+.174*w(9.316*P);s(P,L,.123,.058,.269);let T=g()>.321?[.473,.346,.189]:k>1.03?[.201,.254,.109]:[.159,.136,.091],S=k*(.118+.276*g());for(let D=0;D<7;D++){let M=A(P+(g()-.5)*.096,L+(g()-.5)*.081);M.y-=.035;let F=g()*d*2,R=S*(.643+.608*g()),U=D<3?.967:.15+.69*g(),G=.0021+g()*.0059,N=new h(w(F),.72,v(F)).normalize(),q=new h(-v(F),.47*v(F+.428),w(F)).normalize(),H=.703+g()*.382,j;for(let K=0;K<=3;K++){let V=K/3,_=V*V,O=new h(M.x+R*(.265*V+.447*U*_+.27*V*w(F)),M.y+R*(V-U*_*1.22),M.z+R*(V*.42+_*.396)*v(F)),J=b(O.clone().addScaledVector(q,G*(1-V*.91)),N,(.19+.842*V)*H,T,V);b(O.clone().addScaledVector(q,-G*(1-V*.91)),N,(.146+.701*V)*H,T,V),K&&n.push(j,j+1,J,J,j+1,J+1),j=J}}}z(!0);let C=new ze.DataTexture(f,512,256,ze.RGFormat,ze.UnsignedByteType);return C.magFilter=ze.LinearFilter,C.minFilter=ze.LinearMipmapLinearFilter,C.generateMipmaps=!0,C.needsUpdate=!0,e.faultAtlas.value=C,r.name="Road cut",r}import*as Je from"./lib/three.module.min.js";var Vi=[[403,11.979,-1.035,-60.392,-.18],[444,11.708,2.66,-61.583,.534]],y1=Math.PI*2;function Ki(e){return()=>(e=Math.imul(1664525,e)+1013904223>>>0)/4294967296}function ji(e){return se({uniforms:e,side:Je.DoubleSide,vertexShader:`
     attribute vec4 chip; // kind, brightness, flight time, starting instant
     attribute vec3 offset;
     varying vec3 localPoint,wp;
     varying vec2 finish;
     uniform float seconds5;
     void main(){
        vec3 p=position;
        if(chip.z>0.){
          float t=seconds5-chip.w;
          if(t<0.){gl_Position=vec4(2.,2.,2.,1.);return;}
          float b=clamp(t/chip.z,0.,1.);
          float c=clamp((t-chip.z)/(chip.z*.34),0.,1.);
          p+=offset*(1.-(.918*b+.082*c));
          p.y+=4.86*chip.z*chip.z*(b*(1.-b)+.113*c*(1.-c));
        }
        finish=chip.xy;
        localPoint=position;
        vec4 q=modelMatrix*vec4(p,1.);
        wp=q.xyz;
        gl_Position=projectionMatrix*viewMatrix*q;
     }`,fragmentShader:`
     uniform sampler2D mist;
     uniform float flash,beam,storm;
     uniform vec3 lamp,dir;
     ${pt}
     varying vec3 localPoint,wp;
     varying vec2 finish;
     void main(){
        vec3 n=normalize(cross(dFdx(wp),dFdy(wp)));
        vec3 eye=cameraPosition-wp;
        float d=length(eye);
        vec3 v=eye/max(.0001,d);
        vec3 r=reflect(-v,n);
        vec2 uv=localPoint.xy+localPoint.z*vec2(-.597,.86);
        vec3 coarse=texture2D(mist,uv*2.1).rgb;
        vec3 lime=texture2D(mist,uv*13.76).rgb;
        vec3 pore=texture2D(mist,uv*38.12).rgb;
        float chip=smoothstep(.434,.625,coarse.r*.471+lime.r*.41+pore.g*.218);
        float rut=1.-smoothstep(.004,.027,abs(coarse.b+.3*lime.g-.611));
        float pock=1.-smoothstep(.21,.287,pore.b);
        float aggregate=.56+.336*lime.r+.43*pore.g-.46*rut-.47*pock;
        vec3 body=mix(vec3(.255,.24,.217),vec3(.611,.582,.523),chip);
        if(finish.x<.25)body=mix(vec3(.568,.556,.49),body,.264+.379*coarse.g);
        if(finish.x>1.5)body=mix(vec3(.075,.063,.05),vec3(.396,.217,.109),chip);
        body*=aggregate*finish.y;
        float light=.36+.39*n.y+.25*coarse.g;
        vec3 delta=wp-lamp;
        float torch=filteredTorch(wp);
        float wet=pow(clamp(1.-dot(n,v),0.,1.),3.);
        vec3 col=body*(vec3(.239,.293,.342)*max(.186,light)+flash*.846+vec3(1.,.931,.778)*torch*.94);
        col+=(.019+.117*wet)*max(0.,r.y)*smoothstep(.19,.794,pore.r);
        col+=torch*.14*pow(clamp(dot(v,r),.0,1.),21.);
        float fog=1.-exp(-.029*d);
        gl_FragColor=vec4(mix(col,vec3(.131,.161,.186)+.31*flash,fog),1.);
     }`})}function en(e){let t=[],o=[],a=[];function l(i,m,B,n,f,c=0,p=0,s=[0,0,0]){for(let x of[i,m,B])t.push(...x),o.push(n,f,c,p),a.push(...s)}function r(){let i=new Je.BufferGeometry;for(let[m,B,n]of[["position",t,3],["chip",o,4],["offset",a,3]])i.setAttribute(m,new Je.Float32BufferAttribute(B,n));return i.computeBoundingSphere(),i.boundingSphere.radius+=1.62,new Je.Mesh(i,e)}return{tri:l,mesh:r}}function Oi(e,t){let{tri:o,mesh:a}=en(e),l=32,r=[];for(let B=0;B<l;B++){let n=B%8*.25-1;r.push(B<8?[1,n]:B<16?[-n,1]:B<24?[-1,-n]:[n,-1])}let i=r.map((B,n)=>-.15+.046*Math.sin(n*.58)+t()*.046);for(let B of[-1,1]){let n=[],f=B<0?[-.694,-.643,-.604,-.52,-.38,-.267,null,null]:[null,null,-.033,.165,.317,.474,.565,.64,.694];for(let c=0;c<f.length;c++){let p=f[c],s=Math.min(c,f.length-c-1),x=r.map(([v,w],d)=>{let h=Math.abs(v*w)>.91,A=s<2?t()*(s===0?.046:.021):.0012*t(),b=h?.009+t()*.019:0,z=(.1129-A-b)*v,Q=(.1-A-b)*w;return[p==null?i[d]+B*(.001+.009*t()+.033*s):p-B*(s>1?0:t()*.046),z,Q]});n.push(x);let g=n[c-1];if(g)for(let v=0;v<l;v++){let w=(v+1)%l,d=c<2||c>f.length-2,h=d?.53+.507*t():.883+.064*t();o(g[v],g[w],x[v],+d,h),o(g[w],x[w],x[v],+d,h)}}for(let c of[n[0],n.at(-1)]){let p=c.reduce((s,x)=>s+x[0]/l,0);for(let s=0;s<l;s++)o([p,0,0],c[s],c[(s+1)%l],1,.417+.424*t())}}for(let B of[-1,1])for(let n=0;n<7;n++){let f=(c,p)=>[B*(.61+.124*p),B*.054+.005*Math.sin(c*y1/7)+p*.008,B*.024+.005*Math.cos(c*y1/7)-p*.033];o(f(n,0),f(n,1),f(n+1,1),2,.8),o(f(n,0),f(n+1,0),f(n+1,1),2,.84)}let m=a();return m.matrixAutoUpdate=!1,m.visible=!1,m}function Wi(e){let t=Z?12:21,o=24*t,a=58*t,l=new Uint8Array(o*a),r=new Je.DataTexture(l,o,a,Je.RedFormat);r.magFilter=r.minFilter=Je.LinearFilter,r.needsUpdate=!0,e.crushMap.value=r;let i=!0;function m(B,n,f,c,p,s){if(p<=.01||!Number.isFinite(B+n))return;let x=(B+16)*t-.5,g=(-n-39)*t-.5,v=1/(t*f),w=1/(t*c),d=Math.max(f,c)*t,h=Math.max(0,Math.floor(x-d)),A=Math.min(o-1,Math.ceil(x+d)),b=Math.max(0,Math.floor(g-d)),z=Math.min(a-1,Math.ceil(g+d));if(h>A||b>z)return;i=!1;let Q=Math.cos(s),y=Math.sin(s);for(let u=b;u<=z;u++){let C=u-g;for(let E=h;E<=A;E++){let P=E-x,L=(P*Q-C*y)*v,k=(P*y+C*Q)*w,I=Math.max(0,1-L*L-k*k),T=u*o+E,S=I*I*(.492+.628*I)*p*255;l[T]=Math.max(l[T],Math.min(218,S))}}}return{map:r,footprint:m,clear(){i||(i=!0,l.fill(0),r.needsUpdate=!0)},finish(){i||(r.needsUpdate=!0)}}}function tn(e,t,o){let a=ji(e),l=new Je.Group,r=Ki(656201),i=Wi(e),m=en(a),B=[],n=[],f=o.table,c=(v,w)=>t(-w,v),p=(v,w)=>[(c(v+.04,w)-c(v-.04,w))*12.5,(c(v,w+.04)-c(v,w-.04))*12.5];l.name="Impact";for(let[v,w,d,h,A]of Vi){let b=Oi(a,r);l.add(b),n.push({j:v,at:w,mesh:b});let z=Math.cos(A),Q=Math.sin(A),y=Z?46:89;for(let u=0;u<y;u++){let C=r(),E=.005+(.007+.061*r()**3)*(.46+.69*C),P=(u%2?1:-1)*(.671+.86*r()**3-.27*r()),L=(u%5<2?1:-1)*(.096+r()**2*.822),k=d+z*P-Q*L,I=h+Q*P+z*L,T=c(k,I),[S,D]=p(k,I);if(!Number.isFinite(T+S+D)||Math.abs(S)+Math.abs(D)>1.31)continue;let M=.11+.38*r(),F=w+.084*r(),R=[d+.39*Math.sign(P)*z-k,.113,h+.39*Math.sign(P)*Q-I],U=[k+.156*E,T+(.34+r()*.682)*E,I-.11*E],G=[],N=.434+.654*r(),q=r()*y1;for(let H=0;H<6;H++){let j=q+y1*H/6,K=E*(.54+.56*r()),V=K*Math.sin(j),_=K*Math.cos(j);G.push([k+V,T+S*V+D*_+E*(.037+.375*r()),I+_])}for(let H=0;H<6;H++){let j=G[H],K=G[(H+1)%6];m.tri(j,K,U,1,N,M,F,R),m.tri(K,j,[k,T-E*.756,I],1,.48*N,M,F,R)}B.push([F+M,k,T,I,1.84*E,S,D])}}let s=m.mesh();l.add(s),s.visible=!1,l.visible=!1;let x=-1;function g(v,w){if(l.visible=Math.abs(w.z+67)<60&&Math.abs(w.x)<39,!(!l.visible||v===x||v>25&&x>25&&Math.abs(v-x)<(Z?.027:.013))){x=v,i.clear(),s.visible=v>=11.708;for(let{j:d,at:h,mesh:A}of n){let b=d*16;if(A.visible=v>=h,h-v>.27)continue;A.matrix.set(f[b],f[b+1],f[b+2],f[b+3],f[b+4],f[b+5],f[b+6],f[b+7],f[b+8],f[b+9],f[b+10],f[b+11],0,0,0,1),A.matrixWorldNeedsUpdate=!0;let z=Math.hypot(f[b],f[b+8])||1,Q=f[b]/z,y=f[b+8]/z;for(let u=-2;u<=2;u++){let C=f[b+3]+.278*u*f[b],E=f[b+11]+.278*u*f[b+8],P=c(C,E),L=f[b+7]+.278*u*f[b+4]-P,k=1-$(.108,.681,L);if(k<=0)continue;let I=Math.atan2(y,Q);i.footprint(C,E,.515,.364,.367*k,I),i.footprint(C,E,.339,.247,.726*k,I)}}if(s.visible)for(let[d,h,A,b,z]of B)v+.061>d&&z>.039&&i.footprint(h,b,z*1.149,z*.991,.415*$(-.061,.147,v-d),h);for(let d of o.stones){if(!d.shadow)continue;let{r:h,width:A,cx:b,cz:z,shadow:Q,phase:y}=d;i.footprint(b,z,3.13*h,2.91*h,.492*Q,y),i.footprint(b,z,1.98*h,A*2.17,.879*Q,y);let u=e.lamp.value,C=e.dir.value;if(e.beam.value>.01){let E=b-u.x,P=z-u.z,L=d.baseY-u.y,k=Math.hypot(E,P);if(k<.1||k>9.87||L>-.08)continue;let T=$(.748,.966,(E*C.x+L*C.y+P*C.z)/Math.hypot(k,L))*Q*.678*(1-$(5,9.87,k));if(T<.017)continue;let S=Math.min(3.83*h,k*Math.min(.77,1.414*h/Math.max(.17,-L-.72*h))),D=-Math.atan2(-P,E);i.footprint(b+.59*E*S/k,z+.59*P*S/k,.53*S+h*1.38,A*1.91,T,D)}}i.finish()}}return{root:l,update:g}}var Q1=[[-11.819,40,-1.8212],[-11.426,40.0746,-1.8289],[-11.033,40.1376,-1.8735],[-10.64,40.1792,-1.9122],[-10.247,40.193,-2.0362],[-9.854,40.1767,-2.1356],[-9.461,40.1329,-2.2861],[-9.068,40.0685,-2.4659],[-8.675,39.9934,-2.6417],[-8.282,39.9193,-2.8438],[-7.889,39.8578,-3.0417],[-7.496,39.8184,-3.2774],[-7.103,39.8073,-3.4972],[-6.71,39.8261,-3.7262],[-6.317,39.872,-3.9443]];function on(e){let t=[[],[],[]];for(let[o,a,l,r,i]of e.meta.banks){let m=new Float32Array(e.bytes.buffer,e.off,l*9);e.off+=m.byteLength;let B=new Uint16Array(e.bytes.buffer,e.off,r);e.off+=B.byteLength+2*(r%2),t[o].push({data:m,indices:B,h:i,key:a})}if(e.off!==e.bytes.byteLength)throw Error("Groundcover format");return t}var Ji=[[[.126,.126,.003],[.128,.174,.078],[.129,.255,.101],[.131,.351,.084],[.129,.46,.064],[.129,.531,.037],[.128,.572,.001]],[[.65,.615,.004],[.624,.619,.072],[.572,.624,.115],[.442,.636,.123],[.324,.652,.097],[.229,.672,.047],[.155,.705,.001]],[[.671,.144,.003],[.643,.147,.09],[.561,.152,.122],[.446,.156,.113],[.355,.162,.091],[.294,.169,.04],[.25,.17,.002]]];function*an({bank:e,base:t,side:o,height:a,center:l,point:r,idx:i,shade:m,mobile:B}){let{sin:n,cos:f,sqrt:c,PI:p}=Math,s=(t+20567)*192013+(o+4)*31513>>>0,x=()=>(s=Math.imul(1664525,s)+1013904223>>>0)/4294967296,g=(w,d)=>Math.abs(w+6.087)<1.636&&o>0||o<0&&Math.abs(w-40)<1.06||o===1&&w>42&&w<46&&d>3.21,v=(w,d)=>{let h=a(w,d),A=(a(w,d+.053)-a(w,d-.053))/.106,b=(a(w-.053,d)-a(w+.053,d))/.106;if(!(!Number.isFinite(h+A+b)||Math.abs(A)+Math.abs(b)>1.13))return[h,A,b]};for(let w=0;w<6;w++){let d=t+7*(w+.623*x()+.19)/6,h=.401*n(.752*d-1.623*o)+.314*f(.423*d)+.223*x();if(h<-.272&&w%3)continue;let A=2.923+.291*x()+.067*h,b=1+Math.round((.84+.81*x()+h)*1.13),z=x(),Q=.268+.719*x()-.21*h;for(let y=0;y<b;y++){yield;let u=d+.501*(x()-.5),C=A+.176*(x()-.5);if(g(u,C))continue;let E=l(u)+o*C,P=-u,L=v(u,E),k=z<.26&&y===0?2:z>.573&&y===0?1:0,I=e[k],T=I[Math.floor(x()*I.length)],S=2*p*x(),D=f(S),M=n(S),F=x(),R=k===0?.63+.727*x():k===1?1.013+.604*x():.672+.721*x(),U=Math.min(1,Math.max(0,Q+.413*(x()-.46)));if(!L||B&&(y>1||y===1&&F<.292))continue;let[G,N,q]=L,H=0,j=k===0?.093:k===1?.082:.065;m.push(E,G,P,j*R+.032,N,q,1.18,k===0?.373:k===1?.249:.149),m.push(E,G,P,.009+j*R*(k===0?.63:.28),N,q,1.14,.491);let{indices:K,data:V,h:_}=T;for(let O=0;O<V.length;O+=9){let J=R*(V[O]*D-V[O+2]*M),W=R*(V[O+2]*D+V[O]*M),Y=Math.min(1,Math.max(0,V[O+1]/_)),X=N*J+q*W;if(k===0&&Math.abs(J)+Math.abs(W)>.028){let pe=a(u-W,E+J)-G;Number.isFinite(pe)&&(X=pe)}let ee=V[O+1]*R-.005+X*(k===0?1:1-.62*Y),re=V[O+3]*D-V[O+5]*M,ae=V[O+5]*D+V[O+3]*M,ie=(.547+.51*c(Y))*(.44+.558*V[O+8]),ge=r(E+J,G+ee,P+W,re,V[O+4],ae,F,Y*.8+.036,ie,.495+k*.04,[V[O+6],V[O+7],U]);O||(H=ge)}for(let O=0;O<K.length;O++)i.push(H+K[O])}}for(let w=0;w<33;w++){w%6===0&&(yield);let d=t+7*x(),h=2.903+.482*(x()-.5)+.151*n(d*3.71),A=1+Math.floor(x()**1.16*5);for(let b=0;b<A;b++){let z=d+.347*(x()-.5),Q=h+.21*(x()-.5),y=x()*2*p,u=n(y),C=f(y),E=l(z)+o*Q,P=-z,L=x(),k=.044+.114*x()**1.39,I=(.119+.161*x())*k,T=Math.floor(x()*3),S=Ji[T],D=(x()-.36)*1.55,M=.473+.526*x(),F=.178+.53*x(),R=b*.0013;if(B&&b>1||g(z,Q))continue;let U=v(z,E);if(!U)continue;let[G,N,q]=U;L<.589&&m.push(E,G,P,k*.612,N,q,.91,.426);let H;for(let j=0;j<S.length;j++){let[K,V,_]=S[j],O=j/(S.length-1),J=O-.5,W=n(p*O),Y=.071*k*W+O*O*O*(.0036+.095*k)+R*W,X=u*J*k+.052*k*C*W*D,ee=C*J*k-.052*k*u*W*D,re=I*(.037+W*.931);for(let ae=-1;ae<=1;ae++){let ie=X+ae*re*C,ge=ee-ae*re*u,pe=re*(ae*D*J*.7+.16*ae*ae),me=a(z-ge,E+ie),ce=Y*.887+pe-48e-5,ue=r(E+ie,(Number.isFinite(me)?me:G+N*ie+q*ge)+ce,P+ge,-N-.28*ae*C,.89,-q+.28*ae*u,L,O*O*.094,M*(.979-.189*ae*ae),1.31,[K+(T===0?ae*_:0),V+(T===0?0:ae*_),F]);if(ae===1){let le=ue-2;j&&i.push(H,le,H+1,H+1,le,le+1,H+1,le+1,H+2,H+2,le+1,le+2),H=le}}}}}}import*as Le from"./lib/three.module.min.js";var Yi=`
#define SIMPLE_PCF
${et}
${Oe}
uniform float clock,storm,seconds5,age5,flash,beam;
uniform vec3 lamp,dir,head;
${pt}
uniform sampler2D mist;
${xo}
${Zt}
${qo}
attribute vec4 seedData;
attribute vec3 grain;
varying vec3 col;
varying vec4 localGrain;
varying vec4 broadLeaf;
void main(){
 vec3 p=position;
 float free=seedData.w,seed=seedData.x;
 float d=length(head-p);
 float top=seedData.y;
 bool rooted=(free>.45&&free<.88);
 bool herb=free>.486&&free<.597,fallen=free>1.21;
 broadLeaf=vec4(0.);
 float decay=rooted?smoothstep(8.5,17.8,d):smoothstep(7.8,12.2,d);
 if(herb)decay=smoothstep(4.4,9.12,d);
 // The small objects are fully under the graded surface beyond 12.2 m.
 // Loose leaves keep the transport path as long as the gust is active.
 if(decay>=1.&&!(free>.91&&seed>.59&&age5>2.&&age5<20.)){
    p.y-=rooted?.752:.277;
    col=grain*.12;localGrain=vec4(p,free);
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);return;
 }
 if(free>.45){
   float age=age5-2.06-.031*abs(p.z+49.)-4.18*seed;
   vec3 blow=fieldWind(p.xz,clock,seconds5);
   bool wiry=free>.785&&free<.85;
   vec2 tug=blow.xy*(wiry?.243*top*top:.101*top);
   if(rooted&&!herb)broadLeaf=vec4(wiry?(free-.821)*44.447:(free-.68)*50.,top,seed,0.);
   if(herb){
      float height6=(.103+(free-.495)*1.47)*top;
      tug=blow.xy*height6*top*.527;
      tug+=top*.0062*vec2(cos(2.66*clock+seed*7.),sin(4.93*clock-.597*p.z+seed*7.));
      p.y-=length(tug)*.217*top;
   }
   if(wiry){
     tug+=vec2(.019,.013)*top*top*sin(clock*2.48+p.z*.95+seed*1.15);
     p.y-=.091*top*min(1.,length(blow.xy));
   }
   if(free>.91&&!fallen){tug*=.21;p.y+=.075*top*min(1.,length(blow.xy));}
   if(fallen){tug*=.19;p.y+=.112*top*min(1.,length(blow.xy));}
   p.xz+=tug;p.y-=.036*top*min(1.,length(blow.xy));
   if(free>.91&&seed>.59){
     float k=max(.0,age),r=sin(k*3.819+seed*37.);
     if(k>9.65){gl_Position=vec4(2.,2.,2.,1.);return;}
     p+=vec3(k*(-2.64+.68*r),k*k*1.467+k*(.51+1.65*seed),k*(.774+r*1.6))*smoothstep(.0,.74,k);
   }
 }
 p.y-=(rooted?.752:.277)*decay;
 float s=pcfSun(p,vec3(0.,1.,0.))*day;
 float f=clamp(.51+dot(normal,solar)*.36+.264*top,.07,1.24);
 vec3 ambient=mix(vec3(.497,.593,.693),vec3(.166,.219,.256),storm);
 vec3 direct=vec3(.951,.862,.721)*s*f;
 vec3 stalk6=grain;
 if(herb||fallen){
   vec3 nr=normalize(normal);
   float lit=abs(dot(nr,solar));
   direct=vec3(.946,.886,.742)*s*(.273+.721*lit);
   vec3 v=normalize(head-p);nr*=dot(nr,v)>.0?1.:-1.;
   float wet6=pow(1.-clamp(dot(nr,v),.0,1.),3.78);
   float sun6=pow(max(0.,dot(reflect(-v,nr),solar)),32.);
   float speck=.012+.184*sun6*s+.105*wet6*(.67+.74*s);
   broadLeaf=vec4(grain.xy,grain.z,speck*(.81+.318*storm)*seedData.z);
   stalk6=vec3(1.,.984,.924)*(.971-.19*storm);
 }
 if(rooted&&!herb)stalk6*=colourStand(burnAndGrow(position.xz,seed),top)*(1.-.136*storm);
 vec3 color=stalk6*(ambient+direct+flash*.627)*seedData.z;
 if(storm>.14)color+=incident6(p,normal)*(.14+stalk6*.82)*seedData.z;
 if(free<.1){
   vec3 v=normalize(head-p),nr=normalize(normal);
   float sky=pow(1.-clamp(dot(nr,v),.013,1.),4.2);
   float sparkle=pow(max(.0,dot(reflect(-v,nr),solar)),19.);
   color+=top*(sky*vec3(.054,.067,.081)*(.51+.583*day)+.237*s*sparkle);
 }
 if(beam>.5){
   vec3 q=p-lamp;
   float k=filteredTorch(p);
   color+=k*stalk6*vec3(1.28,1.21,1.03)*seedData.z;
 }
 vec3 fogColour=mix(vec3(.461,.51,.547),vec3(.104,.137,.157),storm);
 localGrain=vec4(position,free);col=mix(fogColour,color,exp(-d*mix(.0028,.0124,storm)));
 if(storm>.039&&p.z< -23.&&d>2.){
   float w=blowingMist(p,head,d);
   vec3 haze=mix(vec3(.319,.36,.369),vec3(.139,.174,.207),storm)+flash*.32+.088*w;
   col=mix(col,haze,storm*min(.85,.047*smoothstep(2.,19.,d)+.473*w));
 }
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`,_i={4:[[323,15.31,33.893,16.701,39.01]],5:[[416,16.74,39.018,27.84,39.754],[237,27.84,39.754,28.13,45.08]],6:[[187,4.01,43.285,6.47,44.134]],15:[[125,-6.23,107.712,-7.76,107.713]]};function*Xi(e,t,o,a,l,r){let m=e*7,B=(e+49821)*4171031+(t+1)*53127>>>0,n=()=>(B=Math.imul(1664525,B)+1013904223>>>0)/4294967296,{cos:f,sin:c,PI:p}=Math,s=2*p,x=[],g=[],v=[],w=[],d=[],h=[];function A(T,S,D,M,F,R,U,G,N,q,H){return x.push(T,S,D),g.push(M,F,R),v.push(U,G,N,q),w.push(...H),x.length/3-1}let b=Z?213:338,z=t===1?_i[e]||[]:[],Q=z.reduce((T,S)=>T+S[0],b);for(let T=0;T<Q;T++){T>0&&T%9===0&&(yield);let S=m+7*n(),D=n()*s,M=a(S),F=c(.716*S+2.94*t)+.74*f(1.769*S-.427*t)+.342*c(3.72*S+.489),R=3.093+.134*F+(n()-.5)*.492,U=n(),G=n(),N=n(),q=T>=b;if(q&&Z&&T%2)continue;let H=q?U<.725?0:U<.867?1:2:U<.5?0:U<.67?1:U<.78?2:3,j=H===0&&N<.22?1.067+n()*1.81:H===3?R+.17:R-.535*n()**2;if(t>0&&S>-7.36&&S<-4.759&&j>2.678||t<0&&S>39.2&&S<40.86&&j>3.07&&H===3||H===3&&F<-.875)continue;let K=M+t*j;if(q){let W=T-b;for(let[Y,X,ee,re,ae]of z){if(W>=Y){W-=Y;continue}let ie=n(),ge=re-X,pe=ae-ee,me=(n()>.5?1:-1)*(.13+.68*Math.sqrt(n())),ce=me/Math.hypot(ge,pe);K=X+ie*ge+ce*pe,S=ee+ie*pe-ce*ge,j=Math.abs(me)<.56?1.1:2.92;break}if(K>26.681&&K<28.18&&S>44.773&&S<47.198||S>40.985&&S<57.124&&K>16.937&&K<27.195||K>14.01&&K<15.44&&S<35.32)continue}let V=-S,_=o(S,K);if(!Number.isFinite(_))continue;let O=(o(S,K+.049)-o(S,K-.049))*10.2041,J=(o(S-.049,K)-o(S+.049,K))*10.2041;if(!(!Number.isFinite(O+J)||Math.abs(O)+Math.abs(J)>2.11))if(H===0){let W=(.0076+.051*G**3)*(j<2.58?.53:1),Y=.58+.263*n(),X=.078+.091*n()+.137*n()**3,ee=[X*(.928+n()*.243),X,X*(.722+.251*n())];W>.0136&&h.push(K,_,V,W*1.944,O,J,.751+Y*.29,.584);let re=G>.746?8:5,ae=A(K+.16*W,_+W*(.47+.161*N),V,0,1,0,N,1,.846+.278*N,0,ee);for(let ie=0;ie<re;ie++){let ge=s*ie/re,pe=f(ge),me=c(ge),ce=(.61+.693*n())*pe*W,ue=(.654+.523*n())*me*W*Y,le=ce*f(D)-ue*c(D),ke=ue*f(D)+ce*c(D),Ce=_+O*le+J*ke,Fe=A(K+le,Ce+(.132+n()*.31)*W,V+ke,le/W,.59,ke/W,N,.4,.624+.21*n(),0,ee);A(K+1.06*le,Ce-.005,V+1.06*ke,le/W,.186,ke/W,N,0,.143,0,ee);let Ke=ie===re-1?ae+1:Fe+2;d.push(ae,Ke,Fe,Fe,Ke,Ke+1,Fe,Ke+1,Fe+1)}}else{let W=H===3?8+Math.floor(7*n()):H===1?5:1;for(let Y=0;Y<W;Y++){let X=H===3,ee=H===2,re=X?t*-1.29+1.171*(n()-.5):D+.42*n(),ae=c(re),ie=f(re),ge=ee?.009+.018*n():X?.00164+.00208*n():.0014+.00236*n(),pe=X?.121+.358*n():ee?.045+.083*n():.051+.254*n(),me=X?.074+.298*n():ee?.003+.012*n():.004+.026*n(),ce=n(),ue=n(),le=ee?[.132+.224*ue,.104+.135*ue,.063+.063*ce]:[.371+.327*ue,.229+.324*ue,.097+.237*ue],ke=(n()-.5)*.114,Ce=(n()-.5)*.136,Fe,Ke=X?Z?8:10:ee?5:3;for(let We=0;We<=Ke;We++){let Be=We/Ke,de=c(Be*3.14159),Qt=.092*pe*de*(ce-.5),je=ke+Be*pe*ae+Qt*ie,Ct=Ce+Be*pe*ie-Qt*ae,Ze=ge*(ee?.023+.912*de*(.667+.416*n()):1-.947*Be*Be),$e=X?me*de*(.84+.24*Be)+.024*Be:me*de,wt=(X?_+O*je+J*Ct:o(S-Ct,K+je))+$e+(X?-.041*(1-Be):.0023*Be-71e-5*(1-Be)),Xt=ee?[.126+.004*de-(.003+.084*de),.126+.433*Be,ue]:le,l1=ee?[.126+.004*de+(.003+.084*de),.126+.433*Be,ue]:le,Io=ee?Be*.169:X?Be:Be*.11,Gt=A(K+je-Ze*ie,wt,V+Ct+Ze*ae,ae*.48,.66,ie*.524,N,Io,(.319+.605*Be)*(.72+n()*.31),X?.66:ee?1.31:1,Xt);A(K+je+Ze*ie,wt+Ze*.41,V+Ct-Ze*ae,ae*.67,.83,ie*.72,N,Io,(.44+.67*Be)*(.841+n()*.22),X?.7:ee?1.31:1,l1),We&&d.push(Fe,Gt,Fe+1,Fe+1,Gt,Gt+1),Fe=Gt}}}}let y=(e+3521)*99007+(t+2)*35539>>>0,u=()=>(y=Math.imul(22695477,y)+1>>>0)/4294967296;for(let T=0;T<30;T++){T%4===0&&(yield);let S=m+u()*7,D=.41*Math.sin(S*1.671+.96*t)+.36*Math.cos(S*3.665)+.294*Math.sin(S*2.412),M=3.132+D*.095+u()*.32,F=T>21,R=a(S)+t*(F?3.87+u()*1.636:M),U=-S,G=o(S,R);if(!Number.isFinite(G)||t>0&&S>-7.565&&S<-4.61||t<0&&S>38.831&&S<41.146||S>42&&S<45.59&&t===1&&R>4.17||F&&S<-10||!F&&D<-.33&&u()<.816)continue;let N=(o(S,R+.05)-o(S,R-.05))*10,q=(o(S-.05,R)-o(S+.05,R))*10;if(!Number.isFinite(N+q)||Math.abs(N)+Math.abs(q)>2.91)continue;let H=Math.max(.02,Math.min(1,.54+.511*D+.496*(u()-.4))),j=(F?.16:.194)+H*(F?.293:.27)+.137*u();h.push(R,G,U,.171+.063*H,N,q,1.29,.406);let K=t*(-1.014-.856*u()),V=u(),_=u(),O=Math.floor((Z?15:24)*(F?.587:.773+.382*H));for(let J=0;J<O;J++){let W=J%11===0,Y=J%3===2,X=K+(u()-.5)*(Y?4.18:2.98),ee=c(X),re=f(X),ae=(u()-.5)*.068,ie=(u()-.5)*.26,ge=j*(.496+.81*u())*(W?.793:1),pe=(.00125+u()*.00282)*(W?.675:1),me=(u()-.5)*.23,ce=W?1.08:Y?.074:.277+.552*u(),ue=u(),le=.68+.314*V+.133*u(),ke=[le*(.519+.335*ue),le*(.354+.378*ue),le*(.218+.283*ue)],Ce=u(),Fe=Math.max(.126,Math.min(.728,.212+.489*Ce+D*.077)),Ke=Z?6:9,We=0;for(let Be=0;Be<=Ke;Be++){let de=Be/Ke,Qt=c(de*p),je=W?.18*de+.12*de*de:Y?de:.32*de+.512*de*de,Ct=ge*je,Ze=me*(.39*de*de+.61*c(de*2.238)*de),$e=ae+Ct*ee+Ze*re,wt=ie+Ct*re-Ze*ee,Xt=G+N*$e+q*wt,l1=W?de*(1-.14*de):Y?Qt*.65+.213*de:1.47*de-(.611+Fe)*de*de+.27*Qt,Io=Xt-.048*(1-de)+Math.max(0,l1)*ce*ge,Gt=pe*(1-.872*de*de)*(W&&de>.68?3.74:1),_a=me+1.641*de+Ce,Xa=Gt*f(X+_a*.356),Za=-Gt*c(X+_a*.356),$a=(.319+.634*Math.pow(de,.68))*(Y?.737:1)*(.933+.147*f(Ce*15+de*6.8)),f1=A(R+$e-Xa,Io-Gt*.27,U+wt-Za,-re*.71,.64,ee*.713,_,de,$a,.7985,ke);A(R+$e+Xa,Io+Gt*.48,U+wt+Za,-re*.35,.91,ee*.35,_,de,$a*.873,.8435,ke),Be>0&&d.push(We,f1,We+1,We+1,f1,f1+1),We=f1}}}yield*an({bank:r,base:m,side:t,height:o,center:a,point:A,idx:d,shade:h,mobile:Z});let C=new Le.BufferGeometry;for(let[T,S,D]of[["position",x,3],["normal",g,3],["seedData",v,4],["grain",w,3]])C.setAttribute(T,new Le.Float32BufferAttribute(S,D));let E=[],P=[],L=[],k=[];for(let T=0;T<d.length;T+=3){let S=d[T]*4,D=v[S+3],M=v[S];(D>.91&&M>.59?E:D>.486&&D<.597?k:D>.45&&D<.88?P:L).push(d[T],d[T+1],d[T+2])}C.setIndex(E.concat(P,L,k)),C.userData={leaves:E.length,roots:E.length+P.length,soil:d.length-k.length,all:d.length},C.computeBoundingBox(),C.computeBoundingSphere(),C.boundingSphere.radius+=.884;let I=new Le.Mesh(C,l);return I.userData.shade=new Float32Array(h),I}function Zi(e,t,o){let l=new Le.InstancedBufferGeometry,r=new Le.InstancedBufferAttribute(new Float32Array(5376*4),4),i=new Le.InstancedBufferAttribute(new Float32Array(5376*4),4);l.setAttribute("position",new Le.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3)),l.setIndex([0,1,2,0,2,3]),l.setAttribute("centre",r),l.setAttribute("grade",i);let m=se({uniforms:o,transparent:!0,depthWrite:!1,side:Le.DoubleSide,forceSinglePass:!0,polygonOffset:!0,polygonOffsetUnits:-1,polygonOffsetFactor:-1,vertexShader:`
     attribute vec4 centre,grade;
     uniform vec3 head;
     uniform float day;
     varying vec3 shade;
     void main(){
        float fade=1.-smoothstep(6.,11.,distance(head,centre.xyz));
        vec2 point=position.xy;
        vec2 q=point*centre.w*vec2(1.,grade.z);
        q+=vec2(-.198,.061)*centre.w*day;
        vec3 p=centre.xyz+vec3(q.x,dot(q,grade.xy)+.00083,q.y);
        shade=vec3(point,grade.w*fade*(.54+.46*day));
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
     }`,fragmentShader:`
     varying vec3 shade;
     void main(){
        float d=dot(shade.xy,shade.xy);
        gl_FragColor=vec4(.020,.017,.014,shade.z*max(.0,(exp(-3.45*d)-.032)*1.023));
     }`}),B=new Le.Mesh(l,m);return B.frustumCulled=!1,B.visible=!1,B.renderOrder=1,e.add(B),n=>{let f=0;for(let c=n-2;c<=n+2;c++){let p=t.get(c);if(p)for(let s of p.children){let x=s.userData.shade;for(let g=0;g<x.length&&f<5376;g+=8)r.setXYZW(f,x[g],x[g+1],x[g+2],x[g+3]),i.setXYZW(f,x[g+4],x[g+5],x[g+6],x[g+7]),f++}}for(let c of[r,i])c.clearUpdateRanges(),f&&c.addUpdateRange(0,f*4),c.needsUpdate=!0;l.instanceCount=f,B.visible=f>0}}function rn(e,t,o,a,l){let r=on(a),i=new Le.Group,m=new Map,B=se({uniforms:{...e,rosette:{value:l}},vertexShader:Yi,fragmentShader:`
     uniform sampler2D mist,rosette;
     varying vec3 col;
     varying vec4 localGrain;
varying vec4 broadLeaf;
     void main(){
       vec2 q=vec2(localGrain.x+.78*localGrain.y,localGrain.z-.29*localGrain.y);
       vec3 patina=texture2D(mist,q*9.71).rgb;
       float rock=1.-step(.1,localGrain.w);
       vec3 stony=mix(vec3(.61,.64,.67),vec3(1.296,1.22,1.215),patina.b);
       float crack=smoothstep(.603,.695,patina.g+.23*(patina.r-.5));
       vec3 c=col*mix(vec3(.741+.379*patina.r),stony*(.86+.41*patina.g-.217*crack),rock);
       bool dead=localGrain.w>1.21;
       if(dead||(localGrain.w>.486&&localGrain.w<.597)){
          float kind=dead?.0:floor((localGrain.w-.48)*25.);
          vec2 uv0=vec2(fract(broadLeaf.x),(kind+clamp(fract(broadLeaf.y),.002,.998))/3.);
          vec3 coat=texture2D(rosette,uv0,-.23).rgb;
          float value=dot(coat,vec3(.321,.544,.135));
          if(value<.057)discard;
          float pigment=smoothstep(.161,.845,broadLeaf.z);
          vec3 yellows=vec3(1.29,.929,.431)*value;
          float veins=mix(.659,1.291,smoothstep(.126,.427,coat.g));
          vec3 tone=mix(coat,vec3(.89,.988,.777)*value,.31);
          if(dead){
            tone=mix(vec3(.552,.346,.197),vec3(1.219,.844,.434),pigment)*value;
            tone*=.651+.688*patina.b;
          }else{
            if(coat.b>coat.g&&coat.r>coat.g*1.14)tone=vec3(.758,.623,.254)*value;
            tone=mix(tone,yellows,.523*pigment);
          }
          c=col*tone*veins+vec3(.797,.866,.915)*broadLeaf.w*(.064+.669*patina.g+.541*value);
       }
       if(localGrain.w>.64&&localGrain.w<.856){
          float side=min(1.,abs(broadLeaf.x));
          float fac=1.-smoothstep(.24,1.18,fwidth(broadLeaf.x));
          float rib=1.-smoothstep(.018,.243,side);
          float edge=smoothstep(.761,1.019,side);
          vec2 vein=vec2(.038*broadLeaf.x+.44*broadLeaf.z,broadLeaf.y*.633+broadLeaf.z*3.689);
          vec3 ink=texture2D(mist,vein).rgb;
          c*=1.+fac*(.343*rib+.146*edge+.341*(ink.b-.52)-.266*smoothstep(.659,.884,ink.r));
          c+=fac*vec3(.023,.024,.013)*rib*ink.g*length(c);
       }
       gl_FragColor=vec4(c,1.);
     }`,side:Le.DoubleSide}),n=new Map,f=Zi(i,m,e),c=-991;function*p(d){let h=new Le.Group;for(let A of[-1,1]){let b=yield*Xi(d,A,t,o,B,r);h.add(b),yield}i.add(h),m.set(d,h),h.visible=Math.abs(d-c)<=3}function s(d,h=!1){if(d<-7||d>22||m.has(d))return!1;let A=n.get(d);A||(A=p(d),n.set(d,A));do if(A.next().done){n.delete(d);break}while(h);return!0}let x=[],g=new Le.Vector3;function v(d,h,A){let b=Math.floor(-d.z/7);if(Math.abs(d.x-o(-d.z))>24){i.visible=!1;return}if(i.visible=!0,c!==b){let y=b>c?1:-1;c=b;for(let[u,C]of m)C.visible=Math.abs(b-u)<=3;for(let u=b-3;u<=b+3;u++)s(u,!0);f(b),x=[b+y*4,b-y*4,b+y*5,b-y*5]}let z=h>2&&h<20;for(let y=b-3;y<=b+3;y++){let u=m.get(y);if(u)for(let C of u.children){let E=C.geometry,P=E.boundingBox.distanceToPoint(d),{leaves:L,roots:k,soil:I,all:T}=E.userData,S=E.boundingSphere,D=z&&A&&g.subVectors(S.center,d).dot(A)<-S.radius-.46,M=P>17.95||D?z?L:0:P>12.35?k:P>9.215?I:T;C.frustumCulled=!z||!L,C.visible=M>0;let F=h>=20?L:0;M&&E.setDrawRange(F,M-F)}}if(!x.length)return;let Q=performance.now();do s(x[0])||x.shift();while(x.length&&performance.now()-Q<.42)}async function w(d,h){let A=Math.floor(d/7),b=performance.now();for(let z=A-3;z<=A+3;z++)for(;s(z);)if(!(performance.now()-b<6.2)){if(await new Promise(Q=>setTimeout(Q,4)),!h())return;b=performance.now()}}return{group:i,update:v,prime:w}}import*as at from"./lib/three.module.min.js";var sn={Loam:44,Asphalt:44,Guard:47,Bolt:47,Conductor:53,Settlement:114,scarp:32,steel:29,fleet:1,salvia:18},nn={Loam:43,Asphalt:23,Guard:21,Bolt:10,scarp:13,steel:15,salvia:32,fleet:Z?48:87};function $i(e){let t={};for(let[a,l,r]of e.meta.list){let i=a.endsWith("List")?new Int32Array(l):r===4?new Uint32Array(l):new Uint16Array(l);new Uint8Array(i.buffer).set(new Uint8Array(e.bytes.buffer,e.off,l*r)),e.off+=l*r,t[a]=i}if(e.off!==e.bytes.byteLength)throw Error("Range data mismatch");let o={};for(let a of Object.keys(nn)){let l=t[a+"List"],r=o[a]=new Map;if(l)for(let i=0;i<l.length;i+=3)r.set(l[i],t[a].subarray(l[i+1],l[i+1]+l[i+2]))}return o}function cn(e,t,o,a,l){let r=$i(l),i=[],m=[],B=a.table;for(let[p,s]of Object.entries(sn)){let x=t[p];if(!x)continue;let g=x.geometry,{position:v,jointID:w,bend:d}=g.attributes,h=v.array,A=g.index.array,b=w?.array,z=d?.array,Q=new Map,y=new Map,u=(I,T)=>Math.floor((I+s*.5)/s)*8192+Math.floor((T+s*.5)/s);if(b)for(let I=0;I<b.length;I++){let T=b[I],S=T*16,D=Q.get(T);if(!D){let U=p==="fleet"?T:u(B[S+3],B[S+11]);D={a:S,id:T,key:U,r:0},Q.set(T,D)}let M=I*3,F=h[M]*h[M]+h[M+1]*h[M+1]+h[M+2]*h[M+2],R=Math.sqrt(F);z&&(R+=Math.sqrt(z[M]**2+z[M+1]**2+z[M+2]**2)/3500),D.r=Math.max(D.r,R)}for(let I=0;I<A.length;I+=3){let T=A[I],S=A[I+1],D=A[I+2],M=b&&Q.get(b[T]),F=M?M.key:u((h[3*T]+h[3*S]+h[3*D])/3,(h[T*3+2]+h[S*3+2]+h[D*3+2])/3),R=y.get(F);if(R||(R={indices:[],bones:new Set,box:new at.Box3},y.set(F,R)),R.indices.push(T,S,D),M)R.bones.add(M);else{let{min:U,max:G}=R.box;for(let N=I;N<I+3;N++){let q=A[N]*3,H=h[q],j=h[q+1],K=h[q+2];U.x=Math.min(U.x,H),U.y=Math.min(U.y,j),U.z=Math.min(U.z,K),G.x=Math.max(G.x,H),G.y=Math.max(G.y,j),G.z=Math.max(G.z,K)}}}let C=new at.Group;C.name=p,e.remove(x),e.add(C),t[p]=C;let E=new A.constructor(A.length*(r[p]?2:1)),P=A.length,L=0;for(let[I,{indices:T,bones:S,box:D}]of y){E.set(T,L);let M=new at.BufferGeometry;for(let[G,N]of Object.entries(g.attributes))M.setAttribute(G,N);M.setDrawRange(L,T.length);let F=L,R=P;if(b&&(M.userData.lightBounds=new at.Box3),b&&r[p])for(let{id:G}of S){let N=r[p].get(G);if(N)E.set(N,P),P+=N.length;else for(let q=0;q<T.length;q+=3)b[T[q]]===G&&(E[P++]=T[q],E[P++]=T[q+1],E[P++]=T[q+2])}else if(r[p]?.has(I)){let G=r[p].get(I);E.set(G,P),P+=G.length}P>R&&P-R<T.length*.915?i.push({g:M,start:F,count:T.length,distant:R,farSize:P-R,box:b?Z?M.userData.lightBounds:null:D,range:nn[p]*(Z?1:1.83),far:!1}):P=R,L+=T.length;let U=new at.Mesh(M,x.material);C.add(U),b?(M.boundingSphere=new at.Sphere,m.push({bounds:M.boundingSphere,joints:[...S],air:p==="fleet",mesh:U})):(M.userData.lightBounds=D.clone().expandByScalar(.016),M.boundingSphere=D.getBoundingSphere(new at.Sphere),M.boundingSphere.radius+=p==="Conductor"?7:.01),/^(Conductor|Settlement|fleet)$/.test(p)||o.add(U)}if(L!==A.length)throw Error("Cell index mismatch");let k=new at.BufferAttribute(P===E.length?E:E.slice(0,P),1);for(let I of C.children)I.geometry.setIndex(k)}let n=-1,f=-1;function c(p,s,x){for(let g of m){if(g.air?f===s:p===n)continue;let v=1e6,w=1e6,d=1e6,h=-1e6,A=-1e6,b=-1e6;for(let{a:u,r:C}of g.joints){if(B[u+15]>.5)continue;let E=B[u+3],P=B[u+7],L=B[u+11];v=Math.min(v,E-C),w=Math.min(w,P-C),d=Math.min(d,L-C),h=Math.max(h,E+C),A=Math.max(A,P+C),b=Math.max(b,L+C)}if(g.mesh.visible=v<=h,!g.mesh.visible)continue;let{bounds:z}=g,Q=z.center,y=g.mesh.geometry.userData.lightBounds;y.min.set(v,w,d),y.max.set(h,A,b),Q.set((v+h)*.5,(w+A)*.5,(d+b)*.5),z.radius=g.joints.length===1?g.joints[0].r:Math.hypot(h-v,A-w,b-d)*.5,g.air&&(g.mesh.visible=Q.lengthSq()<1176*1176)}if(f=s,n=p,!!x)for(let g of i){let{g:v,start:w,count:d,distant:h,farSize:A,box:b,range:z}=g,y=(b?b.distanceToPoint(x):v.boundingSphere.distanceToPoint(x))>z*(g.far?.908:1.023);y!==g.far&&(v.setDrawRange(y?h:w,y?A:d),g.far=y)}}return c(0,0),c}var ln=e=>Object.hasOwn(sn,e);import*as xe from"./lib/three.module.min.js";import*as At from"./lib/three.module.min.js";var e2=`
#define SIMPLE_PCF
${et}
${Oe}
attribute vec4 leaf;
attribute vec2 root;
attribute vec3 blade;
varying vec3 plane;
uniform float clock,storm,flash,beam,seconds5;
uniform vec3 lamp,dir,head;
uniform sampler2D canopy;
varying vec3 tint;
varying vec4 local;
void main(){
 vec3 p=position;
 float h=max(0.,leaf.w);
 vec3 gust=fieldWind(root,clock,seconds5);
 if(leaf.w>0.){
   float tremor=sin(4.89*clock-2.99*root.x+.37*root.y);
   float flex=.503*h+.497*max(0.,h-.212);
   vec2 shift=flex*(.208+.253*gust.z)*gust.xy;
   p.xz+=shift+h*(.024+.022*gust.z)*vec2(tremor,.71*tremor);
   p.y+=.041*h*tremor-.164*flex*length(gust.xy);
 }
 vec3 v=p-head;
 float d=length(v);
 float cover=textureLod(canopy,penumbraUV(p.xz+solar.xz*h*1.73,gust.xy,gust.z),.415).g;
 vec3 n=normalize(normal);
 float lambert=dot(n,solar);
 float leafiness=step(-.01,leaf.w);
 float diffuse=mix(max(0.,lambert),.353+.611*abs(lambert),leafiness);
 float key=pcfSun(p,n)*day*(1.-cover*.756);
 vec3 sky=mix(vec3(.592,.652,.726),vec3(.129,.171,.194),storm);
 vec3 light=sky*(.452+.237*abs(n.y)+.263*h)+key*vec3(1.09,.981,.841)*diffuse+.681*flash;
 if(beam>.5){
    vec3 r=p-lamp;
    light+=vec3(1.1,1.,.864)*smoothstep(.887,.984,dot(normalize(r),dir))/(.703+.098*dot(r,r));
 }
 vec3 sunlit=leaf.rgb*light;
 sunlit+=leafiness*key*vec3(.113,.103,.057)*pow(max(0.,dot(normalize(v),solar)),5.)*h;
 float fog=1.-exp(-d*mix(.0031,.0291,storm));
 vec3 fogCol=mix(vec3(.412,.471,.526),vec3(.106,.131,.163),storm)+flash*.376;
 tint=mix(sunlit,fogCol,fog);
 local=vec4(position,leaf.w);plane=blade;
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}
`,t2=`
 varying vec4 local;
 varying vec3 plane,tint;
 uniform sampler2D mist,wood;
 void main(){
   vec2 uv=vec2(local.z+.211*local.x,local.y-.429*local.x);
   vec2 patchy=texture2D(mist,uv*3.1).rg;
   vec3 color=tint*(.852+.319*patchy.x);
   float op=1.;
   if(plane.z<-.5){
     color*=.59+texture2D(wood,uv*1.783).rgb*1.34;
   }else{
     // Thorny salal leaf margin, paired lateral veins and a slightly
     // eccentric midrib. All coordinates stay attached to the leaf.
     float seed=plane.z;
     float t=clamp(plane.x,0.,1.);
     float y=plane.y+.051*sin(t*7.23+seed)*sin(t*3.14159);
     float side=abs(y);
     float width=pow(max(0.,sin((t-.022)*3.212)),.814)*(.748+.16*sin(seed+t*3.74));
     float fw=max(.003,fwidth(y)+.817*fwidth(t));
     vec2 sampleAt=vec2(seed*.073+t*.881,y*.283+.736*seed);
     vec3 dust=texture2D(mist,sampleAt).rgb;
     float notches=abs(fract(19.*t+.63*dust.g+seed+.323*y)-.5);
     float brim=width-side+.139*(dust.b-.51)+(.027-.116*notches)*(1.-smoothstep(.047,.23,fw));
     brim=max(.035-side,brim);
     if(brim<-.63*fw)discard;
     op=smoothstep(-.513*fw,.637*fw,brim);
     float stem=1.-smoothstep(.006,.031+.58*fw,side);
     float v=8.4*t-side*(1.12+1.01*t)+.482*side*side+.3*(dust.r-.5)+seed;
     float vein=(1.-smoothstep(.012,.086+fw,abs(fract(v)-.5)))*(1.-smoothstep(.067,.24,fw));
     float edge=1.-smoothstep(.016,.193,brim);
     float rot=smoothstep(.543,.731,.51*dust.b+.49*patchy.y+.193*edge);
     float pinhole=smoothstep(.674,.814,dust.g+.104*patchy.x);
     vec3 tone=mix(vec3(1.),vec3(1.12,.749,.537),.884*rot+.435*edge);
     tone*=.669+.477*dust.r+.217*dust.g-.324*pinhole;
     color*=tone*(.894+.157*smoothstep(-.177,.166,y)+.172*vein+.298*stem+.207*edge);
     color+=vec3(.153,.148,.082)*stem*max(.062,tint.r*1.9);
   }
   gl_FragColor=vec4(color,op);
 }
`,{sin:oo,cos:Ea,PI:Ma}=Math,fn=2*Ma,jt=(e,t,o=1)=>e.map((a,l)=>a+o*t[l]),gn=(e,t)=>e.map((o,a)=>o-t[a]),Ca=(e,t,o)=>jt(e,gn(t,e),o),o2=[0,1,0],dn=e=>{let t=Math.hypot(...e)||1;return e.map(o=>o/t)},pn=([e,t,o],[a,l,r])=>[t*r-o*l,o*a-e*r,e*l-t*a],Vo=(e,t=0)=>[Ea(e),t,oo(e)],a2=[[.226,.275,.127],[.351,.337,.156],[.524,.297,.127],[.22,.277,.179],[.426,.391,.182]];function un(e,t,o,a,l,r){let i=[],m=[],B=[],n=[],f=[],c=243809,p=()=>(c=Math.imul(c,1664525)+1013904223>>>0)/4294967296,s,x;function g(y,u,C,E,P=0,L=0,k=-1){return f.push(P,L,k),i.push(...y),B.push(s,x),m.push(u[0]*C,u[1]*C,u[2]*C,E),i.length/3-1}function v(y,u,C,E,P,L,k,I=3){let T=dn(gn(u,y)),S=dn(pn(T,Math.abs(T[1])>.9?[1,0,0]:o2)),D=pn(S,T),M,F;for(let R=0;R<I;R++){let U=R*fn/I,G=jt(D.map(q=>q*oo(U)),S,Ea(U)),N=g(jt(y,G,C),k,.76+.19*G[1],P);g(jt(u,G,E),k,1+.27*G[1],L),R?n.push(M,N,N+1,M,N+1,M+1):F=N,M=N}if(n.push(M,F,F+1,M,F+1,M+1),I>4)for(let R=F+2;R<M;R+=2)n.push(F+1,R+1,R+3,F,R+2,R)}function w(y,u,C,E){let P=Math.round(4*(y+136)),L=Math.round(4*(u+202)),k=Math.ceil(4*C);for(let I=-k;I<=k;I++)for(let T=-k;T<=k;T++){let S=P+T,D=L+I;if(S<0||S>=l||D<0||D>=r)continue;let M=2*(S+l*D),F=Math.max(0,1-(T*T+I*I)/(k*k));a[M]=Math.min(247,a[M]+E*F*F)}}function d(y,u,C,E,P,L,k,I){let T=47.33*k+P+11.283*u;C*=.81+.143*oo(T),E*=.742+.183*Ea(T*1.33);let S=Vo(u,I+.243*oo(T*.845)),D=F=>{let R=jt(y,S,F*C);return R[1]+=C*(.16*oo(F*Ma)-F*F*(.172+.134*oo(T*1.58))),R},M=g(y,L,.53*k,P,0,0,T);for(let F of[.284,.696]){let R=D(F),U=Vo(u+Ma*.5,.55*oo(u*2.59+2*F+T));for(let G of[-1,1]){let N=jt(R,U,G*E);N[1]-=E*.229,g(N,L,k*(.86+.206*F+.066*G),P+.105*F,F,G,T)}}g(D(1),L,k*1.29,P+.105,1,0,T),n.push(M,M+1,M+2,M+3,M+5,M+4),Z&&s<-31.2?n.push(M+1,M+3,M+4,M+1,M+4,M+2):(g(D(.49),L,k*1.153,P+.051,.49,0,T),n.push(M+1,M+3,M+6,M+1,M+6,M+2,M+3,M+4,M+6,M+6,M+4,M+2))}function h(y,u,C,E){let P=o(-u,y);if(!Number.isFinite(P))return;s=y,x=u;let L=[y,P-.11,u],k=fn*p(),I=[.27,.199,.131],T=a2[E],S=4+Math.floor(3*p());w(y,u,.41+.644*C,164);for(let D=0;D<S;D++){let M=k+D*2.399+.73*p(),F=C*(.498+p()*.604),R=jt(L,Vo(M),(.171+.578*p())*C);R[1]+=F;let U=Ca(L,R,.438);U[1]+=.093*C,v(L,U,.014,.008,0,.212,I),v(U,R,.008,.003,.212,.68,I);let G=5+Math.floor(p()*4);for(let N=0;N<G;N++){let q=N/(G-.5),H=Ca(U,R,q),j=M+1.74*(N%2?1:-1)+.459*p(),K=(.12+.264*p())*(.84+.216*C);d(H,j,K,K*(.25+.184*p()),.212+.468*q,T,.467+.516*p()+.212*q,.559*p()-.217),N%3===1&&d(H,j+.837,K*1.23,K*.323,.212+.468*q,T,.781+.443*p(),.369+.368*p())}}}function A(y,u,C,E){s=y,x=u;let P,L,k=[.302,.231,.182];for(let I=0;I<6;I++){let T=I/5,S=jt([y,0,u],Vo(E),T*C),D=.138-.058*T;if(S[1]=o(-S[2],S[0])+D*(.401+.343*oo(3.1*T)),!Number.isFinite(S[1]))return;if(I){v(P,S,L,D,-1,-1,k,7);let M=Ca(P,S,.561);w(M[0],M[2],.56,218);let F=Vo(E+1.13*(I%2?1:-1),.136+.95*p());v(M,jt(M,F,.241+p()*.53),.043,.008,-1,-1,k,4)}w(S[0],S[2],.527,207),P=S,L=D}}for(let[y,u,C,E]of[[-26.7,13,4.24,1.94],[-22,1.88,3.6,-2.07],[-36,-7,5.63,.72],[-19,-20,3.911,-.916],[-32,-29,5.24,-1.45],[-34,-49,3.54,1.91],[-24,-61,4.27,-1.7],[-36,-92,5.08,2.075],[-33,-118,4.861,1.01]])A(y,u,C,E);for(let[y,u,C,E]of[[-24,16,4,1.07],[-35,6,5,1.47],[-17,3,5,.96],[-21,-1.6,4,.78],[-28,-12,4,1.11],[-40,-14,6,1.67],[-16,-20,5,.843],[-34,-20,6,1.33],[-25,-26,4,.939],[-33,-35,6,1.42],[-39,-46,6,1.67],[-27,-54,4,.95],[-22,-59,6,1.11],[-36,-66,5,1.211],[-31,-78,5,1.134],[-35,-92,5,1.91],[-26,-94,4,1.13],[-38,-115,5,1.783],[-30,-121,4,1.142]]){let P=Math.floor(p()*5);for(let L=0;L<C;L++){let k=y+(p()-.5)*6.1,I=u+(p()-.5)*6.7;k>-25&&I<-32&&I>-56||h(k,I,Math.min(k>-31?.852:1.786,E*(.742+p()*.46)),L%4===0?(P+1)%5:P)}}let b=new At.BufferGeometry;b.setAttribute("position",new At.Float32BufferAttribute(i,3)),b.setAttribute("leaf",new At.Float32BufferAttribute(m,4)),b.setAttribute("blade",new At.Float32BufferAttribute(f,3)),b.setAttribute("root",new At.Float32BufferAttribute(B,2)),b.setIndex(n),b.computeVertexNormals(),b.computeBoundingSphere(),b.boundingSphere.radius+=1.53;let z=se({uniforms:{...e,wood:{value:t.bark}},vertexShader:e2,fragmentShader:t2,side:At.DoubleSide,alphaToCoverage:!0}),Q=new At.Mesh(b,z);return Q.name="ForestFloor",_e(Q,1.91,[2,0],24)}var mn=`
uniform float day,storm,flash,clock,beam;
uniform vec3 lamp,dir,solar,head;
${pt}
varying vec3 C;
varying vec2 tex;
varying vec3 F;
varying float fog;
uniform float seconds5;
${Oe}
vec3 sway(vec3 p,float t,float branch){return treeWind(p,t,branch,clock,seconds5);}`;function Ko(e,t,o,a=!1){let l={...t,crownSheet:{value:o.crowns5},twigSheet:{value:o.conifer},barkMap:{value:o.bark},barkN:{value:o.nbark}};return se({defines:{...Z?{MOBILE:1}:{},...e?{[e]:1}:{},...a?{BANK:1}:{}},uniforms:l,side:xe.DoubleSide,alphaToCoverage:e!=="BARK",vertexShader:mn+`
  attribute vec3 mixin;
  void main(){
    tex=uv;
    vec3 p;
    float age,leaf,weight;
    #ifdef RIDGE
      vec2 front=normalize(head.xz-position.xz);
      float h=mixin.y;
      float dry=fract(dot(position.xz,vec2(.371,-.531)));
      float zone=.5+.5*sin(.068*position.x-.076*position.z+2.47*sin(.16*position.z));
      float blush=smoothstep(.71,.979,.734*dry+.371*zone);
      vec3 family=mix(vec3(.612,.68,.749),vec3(1.09,.982,.742),.287*dry+.643*zone);
      family=mix(family,vec3(1.36,1.026,.596),blush*.84);
      float t=(.91-mixin.x)/.836;
      vec2 lateral=vec2(front.y,-front.x);
      p=position+vec3(lateral.x*normal.x,12.*h*t,lateral.y*normal.x);
      age=max(.0,t);leaf=.1;weight=mixin.z;
      p.xz+=(dry-.46)*age*vec2(.853,.377)*h;
      float sunFace=(.783+.391*normal.z*dot(lateral,solar.xz))*(.39+.61*age);
    #else
      p=(modelMatrix*vec4(position,1.)).xyz;
      #ifdef BANK
      age=mixin.x;
      #else
      age=max(.0,position.y*.0833333);
      #endif
      leaf=mixin.z;weight=mixin.y;
      vec3 N=normalize(mat3(modelMatrix)*normal);
      float sunFace=(.39+.64*max(dot(N,solar),0.))*(.411+age*.68);
    #endif
    p=sway(p,age,leaf);
    F=p;
    float d=length(p-cameraPosition);
    float dim=smoothstep(11.,96.,d);
    float fogFar=1.-exp(-max(0.,d-140.)*.0017);
    fog=clamp(1.-exp(-d*mix(.00248,.026,storm))+.179*fogFar,0.,.965);
    vec3 sky=mix(vec3(.482,.597,.699),vec3(.094,.131,.173),storm)*(.51+.48*age);
    C=(sky+day*vec3(.894,.836,.64)*sunFace+flash*.86)*weight;
    #ifdef RIDGE
      C*=family*(.89+.13*age);
    #endif
    if(beam>.5){
      vec3 v=p-lamp;
      float f=filteredTorch(p);
      C+=vec3(1.24,1.14,.899)*f;
    }
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
  }`,fragmentShader:mn+`
  uniform sampler2D mist;
  uniform float lightning;
  ${po}
  uniform sampler2D crownSheet,twigSheet,barkMap,barkN;
  void main(){
    float opacity=1.;
    #ifdef RIDGE
     vec4 pick=texture2D(crownSheet,tex,-.37);
     if(pick.a<.216)discard;
     opacity=smoothstep(.215,.59,pick.a);
     vec3 leaf=pick.rgb*vec3(.733,.703,.735);
    #elif defined(BARK)
     vec3 leaf=texture2D(barkMap,tex).rgb*.791;
     leaf*=.846+.286*texture2D(barkN,tex).r;
    #else
     vec4 pick=texture2D(twigSheet,tex,-.19);
     if(pick.a<.159)discard;
     opacity=smoothstep(.149,.512,pick.a);
     vec3 leaf=pick.rgb*vec3(.733,.723,.717);
    #endif
    vec3 haze=mix(vec3(.443,.51,.536),vec3(.059,.083,.104),storm)+flash*.294;
    vec3 c=mix(leaf*C,haze,fog);
    if(storm>.025)c=mix(c,weatherVeil(leaf*C,F,length(F-cameraPosition),lightning),smoothstep(.025,.284,storm));
    gl_FragColor=vec4(c,opacity);
  }`})}function jo(){let e=[],t=[],o=[],a=[],l=[];return{p:e,n:t,uv:o,m:a,idx:l,add(r,i,m,B,n,f,c){return e.push(...r),t.push(...i),o.push(m,B),a.push(n,f,c),e.length/3-1},geo(){let r=new xe.BufferGeometry;return r.setAttribute("position",new xe.Float32BufferAttribute(e,3)),r.setAttribute("normal",new xe.Float32BufferAttribute(t,3)),r.setAttribute("uv",new xe.Float32BufferAttribute(o,2)),r.setAttribute("mixin",new xe.Float32BufferAttribute(a,3)),r.setIndex(l),r.computeBoundingSphere(),r.boundingSphere.radius+=1.43,r}}}var{sin:ye,cos:Ve,PI:Qo}=Math,r2=(e,t)=>e[0]*t[0]+e[1]*t[1]+e[2]*t[2],go=e=>{let t=Math.sqrt(r2(e,e))||1;return e.map(o=>o/t)},C1=(e,t)=>[e[1]*t[2]-e[2]*t[1],e[2]*t[0]-e[0]*t[2],e[0]*t[1]-e[1]*t[0]],hn=(e,t)=>[e[0]-t[0],e[1]-t[1],e[2]-t[2]];function s2(e,t,o,a,l){let r=jo(),i=jo(),m=new xe.Group;for(let B=0;B<(t+o)*9;B+=9){let n=[e[B],e[B+1],e[B+2]],f=[e[B+3],e[B+4],e[B+5]],c=hn(f,n),p=go(c),s=e[B+6],x=e[B+7],g=e[B+8],v=go(C1(p,Math.abs(p[1])>.927?[1,0,0]:[0,1,0])),w=C1(p,v);if(B<t*9){let d=g===0?11:g===1?5:3;if(Z&&g>1&&o>0&&B/9%3===1)continue;let h;for(let A=0;A<=d;A++){let b=A/d*6.283,z=v.map((C,E)=>C*Ve(b)+w[E]*ye(b)),Q=A/d*(g===0?.93:.428),y=r.add(n.map((C,E)=>C+s*z[E]),z,Q,(n[1]+.35*n[2])*.712,0,g===0?1.24:.822,0),u=r.add(f.map((C,E)=>C+x*z[E]),z,Q,(f[1]+.35*f[2])*.712,0,g===0?1.24:.822,0);A&&r.idx.push(h,y,u,h,u,h+1),h=y}}else{let d=Math.floor(x*4.71+B%5*.3)%4,h=d%2*.5,A=Math.floor(d/2)*.5,b=Math.hypot(...c),z=Math.min(.39,b*.777),Q=[-ye(s),-.21*g,Ve(s)],y=go([Ve(s)*.64,.77,ye(s)*.64]),u;for(let C of[0,.5,1]){let E=n.map((T,S)=>T+(1.15*C-.068)*c[S]);E[1]+=.048*ye(Qo*C);let P=z*(1-.15*C),L=go([y[0],.84+(C-.5)*.32,y[2]]),k=i.add(E.map((T,S)=>T-Q[S]*P),L,h+.002,A+.498-.495*C,0,.81+.31*C,C),I=i.add(E.map((T,S)=>T+Q[S]*P),L,h+.498,A+.498-.495*C,0,.92+.29*C,C);C>0&&i.idx.push(u,u+1,k,u+1,I,k),u=k}}}return m.add(new xe.Mesh(r.geo(),a)),o>0&&m.add(new xe.Mesh(i.geo(),l)),m}function vn(e,t,o,a,l){let{bytes:r,off:i,meta:m}=e,B=r.buffer.slice(i),n=new Float32Array(B),f=[],c=[],p=new xe.Group,s=jo(),x=[],g=Ko("BARK",t,o),v=Ko("TWIG",t,o),w=Ko("RIDGE",t,o),d=0,h=116736,A=[],b=()=>(h=Math.imul(h,1664525)+1013904223>>>0)/4294967296;for(let[U,G,N]of m.sizes){let q=n.subarray(d,d+(G+N)*9);d+=q.length,A.push({id:U,len:G,sprays:N,arr:q})}let z=0,Q=1088,y=1240,u=new Uint8Array(Q*y*2);function C(U,G,N){let q=Math.round((U+136)*4),H=Math.round((G+202)*4),j=Math.ceil(N*15);if(q<0||q>=Q||H<0||H>=y)return;for(let V=-j;V<=j;V++)for(let _=-j;_<=j;_++){let O=q+V,J=H+_;if(O<0||J<0||O>=Q||J>=y)continue;let W=Math.max(0,1-(V*V+_*_)/(j*j)),Y=2*(J*Q+O);u[Y]=Math.min(246,u[Y]+W*W*225)}let K=94*N;for(let V=0;V<K;V+=1.51){let _=Math.sin(Math.PI*V/K),O=(.79+_*9)*N*1.23;for(let J=Math.floor(-O);J<=O;J++){let W=Math.round(q-V),Y=Math.round(H+V*.381+J);if(W<0||Y<0||W>=Q||Y>=y)continue;let X=2*(Y*Q+W)+1;u[X]=Math.min(245,u[X]+Math.max(0,1-J*J/(O*O))*(169+51*b()))}}}for(let U=0;U<m.count;U++,d+=6){let G=n[d],N=n[d+2],q=n[d+3],H=n[d+4],j=n[d+5],K=a(-N,G),V=Number.isFinite(K)?K:n[d+1],_=.878+.279*b(),O=.5+.5*ye(G*.585+Ve(N*.1)*2.33+3.71*ye(N*1.71+G*.086)),J=.47+.26*Ve(.188*G-.106*N)+.246*ye(.227*N+.049*G),W=q*_*(Math.abs(G)<38?1:.518+.536*O+.389*J),Y=Math.abs(G)<38&&N>=-149&&N<52,X=j===2;if(N>-202&&Math.abs(G)<136&&C(G,N,W),j!==2&&Math.abs(G)<68&&c.push({x:G,z:N,h:W,y:V}),Y){let ue=A[X?6+U%2:Math.floor(b()*6)];ue.obj??(ue.obj=s2(ue.arr,ue.len,ue.sprays,g,v));let le=ue.obj.clone();le.position.set(G,V-.041,N),le.rotation.y=H*Qo/180,le.scale.setScalar(W),p.add(le),l.add(le.children[0],!0),z++,f.push([G,N,W*.24+.144]);continue}let ee=X?15:b()<.104?14:b()<.184?9+Math.floor(b()*5):Math.floor(b()*9),re=ee%4*.25,ae=Math.floor(ee/4)*.25,ie=W*(.79+b()*.423)*(.5*448/832*12/.836),ge=.629+b()*.449+.191*J,pe=Math.abs(N+44);if(G>=38&&G<55.47&&pe<29.8&&(G<48.8||W>.673)&&V+13.4*W>-20.8){x.push([G,V,N,W,X]);continue}let me=s.p.length/3,ce=[G,V-.137,N];for(let[ue,le]of[[-1,1],[1,1],[1,0],[-1,0]]){let ke=ue*ie;s.add(ce,[ke,0,ue],re+(ue<0?.0025:.2475),ae+.0025+le*.245,.01+le*.98,W,ge)}s.idx.push(me,me+1,me+2,me,me+2,me+3)}if(d!==n.length)throw Error("forest data");let E=57181347,P=()=>(E=Math.imul(E,1664525)+1013904223>>>0)/4294967296,L=[];for(let[U,G,N,q]of[[-23,-23,.63,3],[-29.1,-12,.973,5],[-18,-3.855,.792,4],[-33,2.38,.732,4],[-26.714,9.244,.532,3],[-15.29,21.46,.836,3],[-31.8,25,.861,4],[-27.714,49.12,.871,3],[-23.5,62.413,.721,5],[-31.1,78.4,.641,4],[-21.616,107.1,.725,3],[-18.014,121.53,.978,4]])for(let H=0;H<q;H++){let j=P()*6.28,K=H?1.788+P()*4.433:0,V=U+K*Ve(j),_=-G+K*ye(j);if(L.some(([W,,Y])=>(V-W)**2+(_-Y)**2<2.589)||f.some(([W,Y])=>(V-W)**2+(_-Y)**2<3.71))continue;let O=a(-_,V);if(!Number.isFinite(O)||V>-11.81||V>-23.5&&_<-32.81&&_>-54)continue;let J=N*(H?.243+P()*.617:1.112);L.push([V,O,_,J]),f.push([V,_,.155+.203*J]),c.push({x:V,y:O,z:_,h:J}),C(V,_,J)}let k=ka(t,o,l,L),I=ka(t,o,l,x,!0);p.add(I),p.add(k),p.add(un(t,o,a,u,Q,y));let T=new xe.DataTexture(u,Q,y,xe.RGFormat);T.minFilter=xe.LinearMipmapLinearFilter,T.magFilter=xe.LinearFilter,T.generateMipmaps=!0,T.needsUpdate=!0,t.canopy.value=T;let S=ka(t,o,l);p.add(S);let D=892001,M=()=>(D=Math.imul(D,1664525)+1013904223>>>0)/4294967296,F=Z?168:237;for(let U=0;U<F;U++){let G=(.077+M()*.891)*Qo,N=147+Math.sqrt(M())*268,q=Math.sin(G)*N,H=-43-Math.cos(G)*N,j=.566+M()*.47,K=.562+M()*.229,V=8.8+M()*31.65;for(let _=0;_<31;_++){let O=M()*Qo*2,J=V*Math.sqrt(M()),W=q+J*Ve(O)*.773,Y=H+J*ye(O)*1.43;if(W<58||W>424||Y<-447||Y>386||W<139&&Y>-199&&Y<93)continue;let X=a(-Y,W);if(!Number.isFinite(X)||X>-16)continue;let ee=j*(.49+M()*.673),re=M()<.063?14:Math.floor(M()*10),ae=re%4*.25,ie=Math.floor(re/4)*.25,ge=ee*(.768+M()*.51)*3.852,pe=s.p.length/3,me=[W,X-.432,Y],ce=K*(.748+M()*.491);for(let[ue,le]of[[-1,1],[1,1],[1,0],[-1,0]])s.add(me,[ue*ge,0,ue],ae+(ue<0?.0025:.2475),ie+.0025+le*.245,.01+le*.98,ee,ce);s.idx.push(pe,pe+1,pe+2,pe,pe+2,pe+3)}}let R=new xe.Mesh(s.geo(),w);return R.renderOrder=2,p.add(_e(R,35,[0,2],22)),{holder:p,count:m.count,close:z,roots:f,anchors:c,banks:S,wood:R}}function ka(e,t,o,a=null,l=!1){let r=jo(),i=jo(),m=new xe.Group,B=Ko("BARK",e,t,!0),n=Ko("TWIG",e,t,!0),f=72681,c=()=>(f=Math.imul(f,1664525)+1013904223>>>0)/4294967296,p=(d,h,A,b,z,Q,y,u=4)=>{let C,E=go(hn(h,d)),P=go(C1(E,Math.abs(E[1])>.91?[1,0,0]:[0,1,0])),L=C1(E,P);for(let k=0;k<=u;k++){let I=2*Qo*k/u,T=P.map((D,M)=>D*ye(I)+L[M]*Ve(I)),S=r.add(d.map((D,M)=>D+T[M]*A),T,.918*k/u,d[1]*.65,z,y,0);r.add(h.map((D,M)=>D+T[M]*b),T,.918*k/u,h[1]*.65,Q,y,0),k&&r.idx.push(C,S,S+1,C,S+1,C+1),C=S}},s=(d,h,A,b,z,Q,y,u)=>{let C=y,E=C%2*.5,P=Math.floor(C/2)*.5,L=.43*ye(2.17*A+y)+.156*ye(7.62*z),k;for(let I of[0,.6,1]){let T=u+(I-.38)*L,S=[-ye(A)*Ve(T),ye(T),Ve(A)*Ve(T)],D=b*(1-I*.031),M=d.map((U,G)=>U+(h[G]-U)*I);M[1]+=.317*b*ye(Qo*I),M[0]+=.33*b*L*I*I*ye(A),M[2]-=.33*b*L*I*I*Ve(A);let F=go([.83*Ve(A),.68+I*.376,.83*ye(A)]),R=i.add(M.map((U,G)=>U-S[G]*D),F,E+.004,P+.496-.491*I,z+I*.018,Q*(.71+.385*I),I);i.add(M.map((U,G)=>U+S[G]*D),F,E+.496,P+.496-.491*I,z+I*.018,Q*(.74+.353*I),I),I&&i.idx.push(k,k+1,R,k+1,R+1,R),k=R}},x=[[18.18,-3.11,4.77,.823],[19.54,-2.23,3.209,.617],[16.31,-1.791,4.21,.672],[14.778,-2.945,5.431,.771],[21.678,-2.43,3.56,.973],[14.23,-4.512,10.31,.393],[24.711,-5.19,28.57,.523],[23.104,-4.51,23.663,.375],[23.99,-5.979,20.38,.376],[23.514,-4.717,10.318,.528]],g=a||Os.concat(x.map(([d,h,A,b],z)=>{if(z===7)return[23.098,-4.568,23.71,.379];let Q=[0,-1,1,2][z];if(Q>=0)return Ks[Q];let y,u=1e7;for(let[C,E,P]of A1){let L=(C-d)**2+(P-A)**2;L<u&&(y=[C,E-.152,P,b],u=L)}return y}));for(let[d,[h,A,b,z]]of g.entries()){if(!l&&d%5===4&&h>28)continue;let Q=z*(l?11.4+1.97*c():9.71+5.225*c()),y=(c()-.46)*.715,u=(c()-.52)*.637,C=l?g[d][4]:d%11===7||!!a&&d%9===4,E=c(),P=(.775+.611*c())*(l?.789:1),L=(.014+.007*c())*Q,k=F=>[h+y*F*F+.112*ye(6.9*F),A+Q*F,b+u*F+.093*ye(7.8*F)],I=k(0);I[1]-=.71;for(let F=1;F<=5;F++){let R=F*.2,U=k(R);p(I,U,L*(1.226-R),L*(1.026-R),R-.2,R,1.15,8),I=U}let T=6.28*c(),S=C?17:Math.ceil(((Z?33:46)+Q*(Z?2.42:3.51))*(l?1.064:a?.804:1)),D=(.127+.114*c())*Q*(l?1.24:a?1.18:1),M=.128+.267*E+(a&&!l&&d%5===2?.213:0);if(l&&!C)for(let F=0;F<18;F++){let R=.772+F*.0127,U=k(R),G=F*2.395+T,N=(1.034-R)*D*(.51+c()),q=[U[0]+Ve(G)*N,U[1]+.229*N+(1-R)*.53+.121,U[2]+ye(G)*N];s(U,q,G,.6*N+.083,R,P*(.63+.67*c()),(d+F)%4,.832*ye(G))}for(let F=0;F<S;F++){let R=.102+.885*(F+c())/S,U=k(R);T+=1.924+1.145*c();let G=C||R<M-.138||R<M+.041&&c()<.593,N=D*Math.pow(1-R,.79)*(.642+.642*c())*(G?.105+.397*c():1.13),q=.333*(1-R)+.391*c()-.158,H=[U[0]+Ve(T)*N,U[1]+N*(.376*R-q),U[2]+ye(T)*N],j=U.map((J,W)=>J+.421*(H[W]-J));j[1]+=(.105+.116*c())*N;let K=R;if(G||F%3===0){let J=.021*N+.0074;if(p(U,j,J,J*.59,R,R,.658,3),p(j,H,J*.59,.002,R,R,.658,3),G&&c()>.31){let W=T+(c()>.5?-1:1)*(.375+.624*c());p(j,[j[0]+.44*N*Ve(W),j[1]+.294*N*(c()-.56),j[2]+.44*N*ye(W)],J*.46,.001,R,R,.73,3)}}if(G)continue;let V=P*(.682+.548*c()),_=(d+(F%3===1?1:0))%4,O=[H[0]+Ve(T)*.16,H[1]+.167*c(),H[2]+ye(T)*.16];if(s(U,O,T,.417*N+.27,K,V,_,(c()-.5)*1.735),N>.281)for(let J=0;J<(Z?2:3);J++){let W=J%2*2-1,Y=U.map((ae,ie)=>ae+(.269+.227*J)*(H[ie]-ae));Y[1]+=.116*N;let X=T+W*(.466+.828*c()),ee=(.31+.474*c())*N,re=[Y[0]+Ve(X)*ee,Y[1]-(.051+.512*c())*ee+.091*R,Y[2]+ye(X)*ee];s(Y,re,X,.326*ee+.196,K,V*(.8+.367*c()),(_+1)%4,W*(.34+c()))}}}let v=new xe.Mesh(r.geo(),B);v.name=l?"estuary_Fir":a?"moraine_Fir":"water_Fir",m.add(_e(v,8.9)),o.add(v,!0);let w=new xe.Mesh(i.geo(),n);return w.name=l?"estuary_Tops":a?"moraine_Tops":"water_Tops",m.add(_e(w,8.9)),m}import*as Ot from"./lib/three.module.min.js";function Bn(e){let t=[],o=[],a=[],l=134653,r=()=>(l=Math.imul(l,1664525)+1013904223>>>0)/4294967296,{sin:i,cos:m,PI:B}=Math,n=B*2;function f(g,v,w,d,h,A,b=0){return t.push(g,v,w),o.push(d,h,A,b),t.length/3-1}function c(g){let v=Float32Array.from({length:g},()=>r()*2-1);return w=>{let d=Math.floor(w*g),h=w*g-d;return d=(d+g)%g,v[d]+(v[(d+1)%g]-v[d])*(h*h*(3-2*h))}}for(let g=0;g<2;g++){let v=g===1,w=[7,15,31,62,131,391,887].map(c),d=c(18),h=c(78),A=c(24),b=v?1140:856,z=[],Q=v?[0,48,107,164]:[0,32,69,145],y=v?[0,21,58,161]:[0,13,41,126],u=t.length/3;for(let C=0;C<b;C++){let E=C/b,P=E*n,L=w[0](E),k=w[1](E),I=w[2](E),T=i(3*P-.4)+.66*i(6*P+.8)+.43*i(13*P),S=v?4.1+T*8.7+L*11.5+k*7.6+I*4.25+w[3](E)*3.6+w[4](E)*2.18+w[5](E)*1.31+.51*w[6](E):-24.7+9.8*i(4*P-1.14)+7.1*m(7*P-.43)+L*7.76+k*7.61+I*4.74+w[3](E)*2.35+w[4](E)*1.3+w[5](E)*.83,D=(v?782:498)+31*L+8.21*d(E)+17.317*I,M=i(P),F=-m(P),R=[];for(let U=0;U<Q.length;U++){let G=D-Q[U]+U*d(E)*8.516,N=S-y[U]+U*(2.95*w[4](E)+1.42*w[3](E)+1.343*d(E)),q=f(M*G,N,F*G-43,g,d(E)*.244+.72+.193*A(E),U*.276);if(U===0&&R.push(M*G,N,F*G-43),U>0){let H=(C+1)%b*Q.length+u+U;a.push(q,q-1,H-1,q,H-1,H)}}z.push(R)}for(let C=0;C<(v?1884:1377);C++){let E=r(),P=.442+.31*h(E)+.143*A(E)+.22*r();if(P<.299)continue;let L=E*b,k=Math.floor(L),I=L-k,T=E*n,S=i(T),D=-m(T),[M,F,R]=z[k].map((K,V)=>K+(z[(k+1)%b][V]-K)*I),U=2.874+r()**1.21*37,G=F-(v?.471:.398)*U-2.13,N=.98+r()*1.447,q=(3.447+P*5.219+4.597*r())*Math.max(.51,Math.min(1,P*1.52)),H=.519+P*.388+r()*.31,j=f(M-S*U+(r()-.5)*1.01,G+q,R-D*U,g,H,0,1);for(let K=0;K<3;K++){let V=T+2.08*K+.0214*r();f(M-S*U+m(V)*N,G,R-D*U+i(V)*N,g,H*(.53+.11*K),.092,-.005)}a.push(j,j+1,j+2,j,j+2,j+3,j,j+3,j+1)}}let p=new Ot.BufferGeometry;p.setAttribute("position",new Ot.Float32BufferAttribute(t,3)),p.setAttribute("relief",new Ot.Float32BufferAttribute(o,4)),p.setIndex(a);let s=se({uniforms:e,side:Ot.DoubleSide,vertexShader:`
 attribute vec4 relief;
 uniform float clock,storm,seconds5;
 varying vec3 P,colour;
 void main(){
   vec3 pos=position;
   float y=max(0.,relief.w);
   float gust=sin(clock*1.61+pos.x*.092-pos.z*.051)+.32*sin(clock*2.73+pos.z*.13);
   pos.x+=y*(.131*gust-storm*(1.528+.612*gust));
   pos.z+=y*(.181*storm*gust);
   P=pos;colour=relief.xyz;
   gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
 }`,fragmentShader:`
 varying vec3 P,colour;
 uniform float clock,day,flash,storm;
 uniform sampler2D mist;
 void main(){

   vec2 drift=vec2(-.00318*clock,.000147*clock);
   vec2 st=vec2(P.x-P.z*.651,P.y*.961+P.z*.281)*.00228;
   vec3 w=texture2D(mist,st+drift).rgb;
   vec3 b=texture2D(mist,st*vec2(4.63,2.87)+w.r*.145).rgb;
   vec3 m=texture2D(mist,vec2(P.x*.129-P.z*.074,P.y*.037+P.z*.198)).rgb;
   float forest=texture2D(mist,vec2(P.x*.0181+P.z*.0223,P.y*.0364+P.z*.0108)+.057*m.b).g;
   float rocks=colour.y*.481+b.g*.194+.224*w.g+.206*m.b+.269*forest;
   vec3 base=mix(vec3(.076,.134,.129),vec3(.237,.271,.250),smoothstep(.376,1.262,rocks));
   base*=.69+.412*m.g+.189*b.r+.141*colour.z+.162*forest;
   float weather=.642+.27*w.g+.181*b.r+.127*day;
   vec3 fog=vec3(.524,.597,.623)*(.814+.18*w.g+.117*b.b);
   float level=smoothstep(-82.,7.,P.y+(w.r-.512)*43.+(b.g-.523)*22.);
   float bed=1.-level;
   float fogged=clamp(.323+.281*colour.x+.16*bed+.218*colour.z+.214*(w.g-.54)+.099*(forest-.5),.26,.894);
   vec3 col=mix(base*weather,fog,fogged);
   col+=.164*pow(bed,3.)*vec3(.427,.437,.404)*smoothstep(.248,.75,w.b+.22*b.b);
   float damp=smoothstep(.015,.82,storm);
   vec3 night=vec3(.114,.143,.174)*(.746+.377*w.b+.136*b.g)+.376*flash;
   col=mix(col,night,damp);
   gl_FragColor=vec4(col,1.);
 }`}),x=new Ot.Mesh(p,s);return x.name="NorthForkDivide",x.renderOrder=7,x.frustumCulled=!1,_e(x,4,[0,2],26)}function wn(e){let t=[];for(let o of["Heath","Loam","Asphalt","Scree"]){let{attributes:a,index:l}=e[o].geometry,r=a.position.array,i=l.array,m=o==="Heath"?18:o==="Loam"?2:1,B=new Map;for(let n=0;n<i.length;n+=3){let f=3*i[n],c=i[n+1]*3,p=i[n+2]*3,s=Math.floor(Math.min(r[f],r[c],r[p])/m),x=Math.floor(Math.max(r[f],r[c],r[p])/m),g=Math.floor(Math.min(r[f+2],r[c+2],r[p+2])/m),v=Math.floor(Math.max(r[f+2],r[c+2],r[p+2])/m);if(!(v*m<-653||g*m>399||x*m<-170||s*m>430))for(let w=s;w<=x;w++)for(let d=g;d<=v;d++){let h=w*4096+d,A=B.get(h);A||(A=[],B.set(h,A)),A.push(n)}}t.push({p:r,i,h:B,spacing:m})}return function(a,l){let r=-1/0,i=-a;for(let{p:m,i:B,h:n,spacing:f}of t){let c=n.get(Math.floor(l/f)*4096+Math.floor(i/f));if(c)for(let p of c){let s=B[p]*3,x=B[p+1]*3,g=B[p+2]*3,v=m[x]-m[s],w=m[x+2]-m[s+2],d=m[g]-m[s],h=m[g+2]-m[s+2],A=v*h-w*d;if(Math.abs(A)<1e-7)continue;let b=l-m[s],z=i-m[s+2],Q=(b*h-z*d)/A;if(Q<-1e-5||Q>1.00001)continue;let y=(v*z-w*b)/A;y<-1e-5||Q+y>1.00001||(r=Math.max(r,m[s+1]+Q*(m[x+1]-m[s+1])+y*(m[g+1]-m[s+1])))}}return r}}import*as be from"./lib/three.module.min.js";function n2(e,t=!1){let o=[],a=[],l=[],r=[],i=[],m=[],B=785221+e*771,n=()=>(B=Math.imul(B,1664525)+1013904223>>>0)/4294967296,f=[Z?5:8,Z?8:12,Z?13:19,Z?6:12][e],c=[1,2,Z?4:5,3][e];for(let p=0;p<f;p++){let y=function(k,I,T){let S=z*(T?2.25:1-k*k*.89)*(e===2?.913:e===3?.691:.983),D=g+A*k+1.27,M=(.14*k+.86*k*k)*d*w,F=s?(.089+.121*b)*Math.sin(3.08*k)+.033*k:w*(k-(x?.015:d*.538)*k*k*k),R=w*Q*k*k;return o.push(v[0]*(h+M)-v[1]*R,v[1]*(h+M)+v[0]*R,F),a.push(Math.cos(D)*S*I,Math.sin(D)*S*I,k,b),l.push(h*v[0],h*v[1],T+.141*I,s?1:0),o.length/3-1},s=e===3,x=e===2&&p%7===0,g=p*2.39996+n()*.64+1.2*e,v=[Math.cos(g),Math.sin(g)],w=x?1.17+n()*.28:s?.3+n()*.59:.46+n()*.721,d=s?.95:x?.119:.249+n()*.72,h=.014+n()*(e===1?.219:.146),A=(n()-.5)*2.32,b=n(),z=(.00241+n()*.00376)*(x?.55:s?1.31:e===0?1.48:e===1?1.26:1.045),Q=(n()-.5)*.225,u=o.length/3,C=t?c*(e===1?3:2):c,E=y(0,-1,0),P=y(0,1,0);for(let k=1;k<C;k++){let I=k/C,T=y(I,-1,0),S=y(I,1,0);r.push(E,P,T,P,S,T),E=T,P=S}let L=y(1,0,0);if(r.push(E,P,L),t){let k=C/c;for(let I=u;I<=L;I++){let T=I-u,S=Math.floor(T/2),D=Math.floor(S/k),M=S/k-D,F=Math.min(L,u+D*k*2+T%2),R=Math.min(L,F+2*k);for(let U=0;U<3;U++)i.push(o[F*3+U]*(1-M)+o[R*3+U]*M);i.push((D*D*(1-M)+(D+1)*(D+1)*M)/(c*c));for(let U=0;U<2;U++)m.push(a[F*4+U]*(1-M)+a[R*4+U]*M)}}if(x)for(let k=0;k<4;k++){let I=.81+k*.048,T=k%2?1:-1;r.push(y(I,-.38,1),y(I+.017,.5,1),y(I+.089,T*1.57,1))}if(t)for(let k=L+1;k<o.length/3;k++)i.push(...o.slice(k*3,k*3+3),a[k*4+2]**2),m.push(...a.slice(k*4,k*4+2))}return{coarse:new be.Float32BufferAttribute(i,4),ends:new be.Float32BufferAttribute(m,2),position:new be.Float32BufferAttribute(o,3),blade:new be.Float32BufferAttribute(a,4),stem:new be.Float32BufferAttribute(l,4),index:new be.Uint16BufferAttribute(r,1)}}var i2=`
#define SIMPLE_PCF
${et}
${Oe}
attribute vec4 crown;
attribute vec4 blade,stem,trait;
#ifdef DETAIL6
attribute vec4 coarse;
attribute vec2 ends;
#endif
#if LEVEL>0
varying vec4 reed6;
#endif
uniform float clock,storm,flash,beam,seconds5;
uniform vec3 lamp,dir,head;
${pt}
varying vec3 c;
uniform sampler2D mist,canopy;
${xo}
${Zt}
${qo}
void main(){
 vec3 p=crown.xyz;
 vec2 delta=p.xz-head.xz;float d=length(delta);
 float t=blade.z,h=crown.w;
 h*=1.15+.27*(1.-smoothstep(.16,.6,h));
 float q=trait.w*6.2831853;
 float f=trait.x;
 #if LEVEL==0
 float retire=floor(f*.5);
 f-=retire*2.;
 #endif
 float angle=q+.56*sin(p.z*1.6+p.x*1.91);
 float cs=cos(angle),sn=sin(angle);
 mat2 orient=mat2(cs,sn,-sn,cs);
 vec2 base=orient*stem.xy;
 float phase=p.z*.75+p.x*.76;
 float variation=.978+.25*cos(phase+blade.w*20.+q);
 float fade=1.-smoothstep(FADE_IN,FADE_OUT,d);
 #if LEVEL==0
 // Reduce scattered crowns along a five-metre interval before they leave
 // the draw list. Both eyes share the rank, so turning cannot pop the ring.
 if(retire>0.)fade*=1.-smoothstep(retire*.25-4.673,retire*.25-.26,d);
 #endif
 float spread=h*variation*(.25+.75*fade);
 vec2 wind=vec2(-.109+.045*sin(phase+clock*2.1),.016*sin(q+clock*3.12));
 wind+=vec2(-.067,.022)*sin(p.x*1.65+clock*2.59+p.z*.11);
 #if LEVEL==0 || LEVEL==1
 // Mid- and far-range grass shares the travelling gust with the crowns.
 vec3 force=vec3(.06*cos(phase+clock*1.13),.029*sin(phase*1.73+clock*2.46),0.);
 if(seconds5>.024)force=fieldWind(crown.xz,clock,seconds5);
 #else
 vec3 force=fieldWind(crown.xz,clock,seconds5);
 #endif
 float howl=min(1.12,length(force.xy))*.95;
 wind+=.784*force.xy;
 wind+=force.z*vec2(.099,.066)*sin(clock*8.97+q*2.84+5.*t+phase)*t;
 float push=(1.-smoothstep(.02,.57,d))*(1.-stem.w);
 vec2 offset=push*delta/(d+.036);
 float wide=1.;
 #if LEVEL==0
 wide+=smoothstep(6.,19.,d)*2.237+smoothstep(16.,39.,d)*2.22;
 wide*=smoothstep(1.527,4.86,d);
 #elif LEVEL==1
 wide+=smoothstep(3.,14.,d)*2.125;
 wide*=.379+.621*smoothstep(.68,4.982,d);
 #endif
 vec2 width6=blade.xy;
 vec3 pose6=position;
 float curl6=t*t;
 #ifdef DETAIL6
 float micro=smoothstep(DETAIL6-.738,DETAIL6-.302,d);
 width6=mix(width6,ends,micro);
 pose6=mix(pose6,coarse.xyz,micro);
 curl6=mix(curl6,coarse.w,micro);
 #endif
 vec2 stroke=orient*width6*wide;
 vec2 a=spread*(orient*pose6.xy+curl6*(wind*.89+offset*.63)*(1.-.945*stem.w))+stroke;
 vec2 local=spread*base;
 float hFinal=spread*pose6.z*(1.-.36*howl-.58*push)*fade;
 p.y+=dot(mix(local,a,stem.w),trait.yz)+hFinal-mix(.031,.013,stem.w)*(1.-t)-.26*(1.-fade);
 p.xz+=a;
 float sun=pcfSun(p,vec3(0.,1.,0.))*day;
 // Sun flecks sweep over the tufts and the soil together. Sample towards
 // the key light along each blade, keeping its toe on the same shadow.
 if(day>.002) {
    vec2 shadeAt=p.xz+solar.xz*max(0.,hFinal)/max(.2,solar.y);
    float cover=textureLod(canopy,penumbraUV(shadeAt,force.xy,force.z),.0).g;
    sun*=1.-.817*cover;
 }
 float seedling=step(.57,stem.z);
 float fold=stem.z-seedling;
 #if LEVEL>0
 reed6=vec4(fold*7.092,t,fract(trait.w*2.328+blade.w),(1.-seedling)*(1.-smoothstep(1.85,4.67,d)));
 #endif
 float top=clamp(t+.11*blade.w+.18*seedling,0.,1.);
 vec3 view=normalize(head-p);
 float sheen=pow(max(0.,-dot(view,solar)),3.);
 float side=abs(dot(stroke,solar.xz))/(length(stroke)+.00001);
 float color=clamp(f*.68+blade.w*.42+.072*sin(21.*q+6.*blade.w),0.,1.);
 vec3 baseColour=mix(vec3(.148,.144,.074),vec3(.659,.496,.27),color);
 baseColour=mix(baseColour,vec3(.687,.571,.352),seedling*.62+stem.w*.30);
 vec2 clumps6=burnAndGrow(crown.xz,.579*trait.w+.421*blade.w);
 baseColour*=colourStand(clumps6,top);
 baseColour*=1.-.163*storm;
 float brightness=(.55+.727*blade.w)*(.797+.322*trait.w)*(1.+fold*(.804+.417*sin(t*5.+q)));
 float ao=mix(.299,1.,pow(top,.683))*(1.-.29*stem.w);
 ao*=.814+.225*smoothstep(-.46,.57,sin(q*8.+phase+blade.w*14.));
 float aoFar=mix(1.017,.911,smoothstep(7.,36.,d));
 vec3 light=mix(vec3(.38,.429,.475),vec3(.183,.213,.248),storm);
 light+=sun*vec3(1.06,.969,.815)*(.526+.33*side+.34*top+.56*sheen);
 float flashlight=0.;
 if(beam>.5)flashlight=.912*filteredTorch(p);
 c=baseColour*brightness*ao*aoFar*(light+flash*.63+flashlight*vec3(1.33,1.29,1.21));
 if(storm>.142&&p.z< -17.&&p.z> -89.)c+=incident6(p,vec3(0.,1.,0.))*(.087+baseColour*.845)*(.12+.88*ao);
 // Diffuse light reflected from dry soil at the base of the blades.
 float bounced=(1.-smoothstep(.076,.791,top))*(.46+.28*f+.19*blade.w);
 c+=vec3(.138,.089,.042)*colourStand(clumps6,.21)*bounced*(.126+.897*day+.67*flash);
 c+=sun*top*(.009+.055*sheen)*vec3(1.,.78,.51)*(1.-clumps6.y*.718);
 float tip6=pow(clamp(.71*side+.362*top,.0,1.),6.);
 c+=vec3(.054,.068,.079)*storm*tip6*(.343+.27*howl+.511*flashlight)*top;
 vec3 fog=mix(vec3(.464,.524,.549),vec3(.045,.071,.089),storm)+flash*.27;
 fog+=storm*(vec3(.023,.027,.035)+.21*flash+.052*lightning);
 c=mix(fog,c,exp(-d*mix(.0028,.0161,storm)));
 float crest=clamp(.095*(p.z+22.),-6.3,1.6)+.054*max(-p.x,0.);
 float above=p.y-crest-1.03;
 c+=storm*smoothstep(2.45,28.0,d)*(.004+.018*exp(-.15*above*above));
 if(storm>.039&&p.z< -23.&&d>2.){
    float w=blowingMist(p,head,d);
    vec3 fogLayer=mix(vec3(.319,.36,.369),vec3(.139,.174,.207),storm)+flash*.32+.088*w;
    c=mix(c,fogLayer,storm*min(.85,.055*smoothstep(2.,19.,d)+.496*w));
 }
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;function xn(e,t){let o=[Z?[24,44]:[37,61],Z?[7.3,12.5]:[10.5,18.5],Z?[2.96,4.98]:[4.35,6.89],Z?[2.17,3.85]:[3.92,6.38]],a=Z?1.476:2.27,l=[0,1,2,3,1,2];o.push(o[1],o[2]);let r=l.map((L,k)=>n2(L,k>=4)),i=o.map(([L,k],I)=>se({uniforms:t,side:be.DoubleSide,defines:{LEVEL:l[I],...I>=4?{DETAIL6:a.toFixed(3)}:{},FADE_IN:L.toFixed(2),FADE_OUT:k.toFixed(2)},vertexShader:i2,fragmentShader:`
  varying vec3 c;
  #if LEVEL>0
   varying vec4 reed6;
   uniform sampler2D mist;
  #endif
  void main(){
    vec3 colour=c;
    #if LEVEL>0
     // Feather the midrib below a pixel instead of creating bright aliases.
     float span=fwidth(reed6.x);
     float wet=reed6.w*(1.-smoothstep(.289,1.643,span));
     if(wet>.001){
        vec2 uv0=vec2(.046*reed6.x+.734*reed6.z,.83*reed6.y+reed6.z*3.97);
        vec3 vein=texture2D(mist,uv0).rgb;
        float edge=abs(reed6.x);
        float stem6=1.-smoothstep(.037,.259+span*.153,edge);
        float fleck=smoothstep(.507,.866,vein.g+.123*vein.r);
        colour*=1.+wet*(.291*stem6+.179*smoothstep(.68,.966,edge)+.273*(vein.r-.55)-.259*fleck);
        colour+=wet*stem6*vein.b*vec3(.033,.024,.014)*length(c);
     }
    #endif
    gl_FragColor=vec4(colour,1.);
  }`})),{meta:m,bytes:B,off:n}=e,f=m.length,c=new be.Group,p=[],s=n+6*f,x=m.stride;for(let[L,k,I,T,S]of m.cells){let D=new Float32Array(I*4),M=new Float32Array(I*4);for(let G=0;G<I;G++){let N=G+k,q=G*4;D[q]=B.getUint16(n+N*2,!0)/512-50,D[q+1]=B.getUint16(n+(f+N)*2,!0)/800-47,D[q+2]=B.getUint16(n+(f*2+N)*2,!0)/300-161,D[q+3]=B.getUint8(s+N)/222,M[q]=B.getUint8(s+f+N)/255,M[q+1]=(B.getUint8(s+2*f+N)-128)/91,M[q+2]=(B.getUint8(s+3*f+N)-128)/91,M[q+3]=B.getUint8(s+4*f+N)/255}let F=0;for(let G=0;G<I;G++){let N=G*4,q=D[N],H=-D[N+2];if(Number.isFinite(Bo(H,q))||q>26.52&&q<28.306&&H>44.732&&H<47.279)continue;let j=qr(H,q);j<.427+.127*M[N]||(j<1.18&&(D[N+3]*=Math.max(.047,Math.min(1,(j-.426+.068*M[N])*1.38))),!(q<-5.94&&q>-12.33&&Math.abs(H-40-.193*Math.sin((q+11.819)*1.01018))<.697+M[N]*.096)&&(na(q,H)>2e-4||H<-4.7&&H>-7.36&&q>3.31&&q<9.68||H<-19.8&&H>-32&&q>11.9&&q<15.36||(F!==G&&(D.copyWithin(F*4,N,N+4),M.copyWithin(F*4,N,N+4)),F++)))}if(!F)continue;let R=(L%20+.5)*x-50,U=50-(Math.floor(L/20)+.5)*x;p.push({x:R,z:U,size:F,crown:D,trait:M,y:(T+S)*.5+.37,deltaY:(S-T)*.5})}let g=Z?[11e4,22300,11e3,10500]:[155e3,36120,15700,15e3];g.push(1330,1330);let v=r.map((L,k)=>{let I=new be.InstancedBufferGeometry;if(I.setIndex(L.index),k>=4)for(let M of["coarse","ends"])I.setAttribute(M,L[M]);for(let M of["position","stem","blade"])I.setAttribute(M,L[M]);let T=new be.InstancedBufferAttribute(new Float32Array(g[k]*4),4),S=new be.InstancedBufferAttribute(new Float32Array(g[k]*4),4);T.setUsage(be.DynamicDrawUsage),S.setUsage(be.DynamicDrawUsage),I.setAttribute("crown",T),I.setAttribute("trait",S),I.instanceCount=0;let D=new be.Mesh(I,i[k]);return D.frustumCulled=!1,c.add(D),{g:I,node:D,a:T,b:S,n:0,end:(o[k][1]+.284)**2}}),w=1e6,d=1e6,h=1e6,A=null,b=null,z=new be.Vector3,Q=new be.Vector3(0,0,-1),y=es(),u=new be.Quaternion,C=0,E=0;function P(L,k,I=Q,T=!1,S,D,M){let F=D?.projectionMatrix.elements[0],R=D?.projectionMatrix.elements[5],U=L.x,G=L.y,N=L.z;if((!T||!S||Math.abs(u.dot(S))>.9988)&&F===C&&R===E&&b===T&&A===k&&Math.abs(U-w)+Math.abs(N-d)<.176&&Math.abs(G-h)<.251&&z.dot(I)>.9951)return;C=F,E=R,S&&u.copy(S),y.select(S,D,M),A=k,b=T,w=U,h=G,d=N,z.copy(I);for(let K of v)K.n=0;let q=I.x,H=I.y,j=I.z;for(let K of p){let{x:V,y:_,z:O,size:J,crown:W,trait:Y,deltaY:X}=K;if(k&&(V<6||O>11&&O<26||O<-6))continue;let ee=V-U,re=O-N,ae=_-G,ie=Math.max(0,Math.abs(ee)-2.5),ge=Math.max(0,Math.abs(re)-2.5),pe=ie*ie+ge*ge;if(pe>v[0].end||ee*q+ae*H+re*j<-6.83-X)continue;let me=T?.156:.517,ce=T?2.97:2.685;if(Z&&y.outside(ee,ae,re,ee*q+ae*H+re*j,6.93+X))continue;let ue=Math.ceil(J*(Z?.88:1)),le=pe>v[1].end?1:pe>v[2].end?2:4;for(let ke=0;ke<J;ke++){let Ce=ke*4,Fe=W[Ce]-U,Ke=W[Ce+2]-N,We=W[Ce+1]-G,Be=Fe*Fe+Ke*Ke;if(Be>v[0].end)continue;let de=Fe*q+We*H+Ke*j+ce;if(de<=0||de*de<me*me*(Be+We*We)||Z&&y.outside(Fe,We,Ke,de-ce,.406+W[Ce+3]*2.673))continue;let Qt=ke/J;for(let je=0;je<le;je++){let Ct=(je===1||je===2)&&Be<a*a&&v[je+3].n<g[je+3]?je+3:je,Ze=v[Ct];if(Be>Ze.end||Ze.n>=g[Ct])continue;if(je===0){if(Be<.65||Qt>(Z?.312:.557)&&Be>(11+(1-Qt)*20.41)**2)continue}else if(ke>=ue)continue;let $e=Ze.n++*4,wt=Ze.a.array,Xt=Ze.b.array;wt[$e]=W[Ce],wt[$e+1]=W[Ce+1],wt[$e+2]=W[Ce+2],wt[$e+3]=W[Ce+3],Xt[$e]=Y[Ce]+(je===0&&Qt>(Z?.312:.557)?2*Math.floor(4*(11+(1-Qt)*20.41)):0),Xt[$e+1]=Y[Ce+1],Xt[$e+2]=Y[Ce+2],Xt[$e+3]=Y[Ce+3]}}}for(let{node:K,g:V,a:_,b:O,n:J}of v)if(K.visible=J>0,V.instanceCount=J,!!J)for(let W of[_,O])W.clearUpdateRanges(),W.addUpdateRange(0,J*4),W.needsUpdate=!0}return{holder:c,update:P,count:f}}var E1={},Ae={},c2=new Ie.TextureLoader,Co=(e,t,o)=>e+(t-e)*o,ct=(e,t,o)=>Math.min(o,Math.max(t,e)),M1=new Map;function Eo(e){return M1.has(e)||M1.set(e,l2(e).catch(t=>{throw M1.delete(e),t})),M1.get(e)}async function l2(e){if(Ae[e])return;let t=e.endsWith("Light"),o=await c2.loadAsync("res/"+e+(t||e==="duff"?".png":".webp")+"?v=5");o.flipY=!1,t?(o.generateMipmaps=!1,o.minFilter=o.magFilter=Ie.LinearFilter):(e!=="sward"&&(o.wrapS=o.wrapT=Ie.RepeatWrapping),o.anisotropy=Z?/asphalt|road|Deck|oxide/i.test(e)?4:/thatch5|duff|earth/.test(e)?2:1:/asphalt|Deck|Tile|road|rust|oxide|peel|wall|earth|Edge/i.test(e)?16:4),Ae[e]=o,Ro(e)}function k1(e,t){return(t<0?[5.145,8.255,11.04,12.91]:[8.59]).some(o=>Math.abs(e-o)<.231)}function An(e,t){return e>=4.33&&e<13.407&&Math.abs(t)<2.141}function f2(e,t){let o=Math.abs(t);return e<-1.58||e>16.4||o>4.42||e<1.96&&o>3||e>1.84&&e<2.84&&t<-1.514||e>2.72&&e<14.14&&o>1.936&&o<2.549&&!k1(e,t)||e>4.48&&e<5.7&&t>1.95&&t<3.47||e>4.54&&e<5.52&&t>.78&&t<=1.95||e>4.63&&e<5.58&&t<-1.33&&t>-1.93&&!k1(e,t)||e>7.62&&e<8.76&&t<-1.41&&t>-1.96&&!k1(e,t)}function d2(e,t){if(e<2.7||e>14.31||Math.abs(t)>2.46)return 0;let o=0;for(let a=0;a<12;a++){let l=a<5?2.9+.48*a:5.3+.32*(a-5);o-=(a<5?.09:.15)*$(l-.149,l+.149,e)}return o=Math.max(-1.196,o),k1(e,t)&&(o*=1-$(1.35,2.41,Math.abs(t))),Math.max(o,Math.min(0,(e-13.923)*(.17165/.306)))}var p2=[[[-44,16],[21,34],[45,65],[70,107],[119,144]],[[-30,-9],[17,32],[56,100],[112,162]]];function bn(e,t,o,a){let l=e-o,r=t-a;if(Math.abs(l)>8.2||Math.abs(r)>5.21)return!1;if(r>4.42)return Math.abs(l+3)>.63;let i=Math.abs(r+1)<.141;return Math.abs(l)>7.45||r<-4.44||Math.abs(l-.95)<.372&&r<3.14&&!i||l<-2.2&&Math.abs(r+1)<.38}function g2(e,t,o,a,l){let r=B=>{let n=(B+91)*900/271,f=Math.floor(n);return Co(e.road[f],e.road[f+1],n-f)*.001};function i(B,n){if(t)return d2(B,n);let f=Math.max(a(B,n),Bo(B,n));if(n>-12.15&&n<-5.277&&B>38.86&&B<41.13){let c=ct((n+11.733)/.393,0,Q1.length-1.001),p=Math.floor(c),s=Q1[p],x=Q1[p+1],g=c-p,v=Math.abs(B-Co(s[1],x[1],g)),w=Co(s[2],x[2],g),d=$(-12.14,-11.83,n)*(1-$(-6.323,-5.293,n))*(1-$(.629,.837,v));f+=Math.max(0,w-f)*d}if(Math.abs(B-43)<8.55&&Math.abs(n+17.8)<6.24){let c=(1-$(5.32,6.24,Math.abs(n+17.8)))*(1-$(7.76,8.55,Math.abs(B-43)));return Co(f,Math.max(-1.77,f),c)}if(n>=26.569&&n<28.29&&Math.abs(B-46)<1.269){let c=(1-$(27.997,28.265,n))*(1-$(1.02,1.268,Math.abs(B-46)));f+=Math.max(0,-11.014-f)*c}if(Math.abs(B-49)<8.55&&Math.abs(n-22)<6.24){let c=(1-$(5.32,6.24,Math.abs(n-22)))*(1-$(7.76,8.55,Math.abs(B-49)));return Co(f,Math.max(-11.02,f),c)}return Number.isFinite(f)?f:0}function m(B,n){if(t)return f2(B,n);if(B<-28||B>139||Math.abs(n)>30)return!0;let f=n-r(B);if(!o.release.some(([p,s,x,g])=>oe.seconds5.value>p+.223&&Math.abs(n-s)<1.52&&Math.abs(B+g)<1.255)&&Math.abs(Math.abs(f)-3.2)<.36&&p2[f>0?1:0].some(([p,s])=>B>p-.19&&B<s+.19)||l.roots.some(([p,s,x])=>(n-p)**2+(B+s)**2<x*x)||n>-11.55&&n<-6.116&&Math.abs(B-39.151-.193*Math.sin((n+11.819)*1.01018))<.149)return!0;if(n<-12.4&&n>-22.68&&B>35.214&&B<50.88){let p=(s,x,g,v)=>n>s-.21&&n<x+.21&&B>g-.21&&B<v+.21;if(p(-22.111,-21.31,40.99,42.413)||p(-21.21,-20.83,41.053,41.472)||p(-16.86,-15.912,43.151,43.564)||p(-22,-18.29,50,50.642)||p(-15.616,-14.859,37.084,38.741)||p(-18.021,-17.415,35.604,38.108)||p(-20.151,-19.46,45.568,47.286)||p(-15.714,-15.087,47.02,48.85)||p(-14.53,-12.976,39.017,39.388)||p(-13.94,-13.29,48.945,50.447))return!0}return bn(B,n,43,-17.8)||bn(B,n,49,22)||Math.abs(B-114)<5&&Math.abs(n+18)<4.78&&(Math.abs(B-114)>1.54||n<-19.68)?!0:B>29.9&&B<33&&Math.abs(n+14.76)<.45}return{altitude:i,blocked:m,center:r}}function u2(e){let t=e?436:2400,o=[];for(let i=0;i<t;i++){let m=Math.random(),B=Math.random(),n=Math.random();o.push(m,B,n,0,m,B,n,1)}let a=new Ie.BufferGeometry;a.setAttribute("position",new Ie.Float32BufferAttribute(o,4));let l=se({uniforms:oe,transparent:!0,depthWrite:!1,blending:Ie.AdditiveBlending,vertexShader:`
 uniform float clock,storm;uniform vec3 head;varying float f;
 void main(){vec3 p=position;float e=mod(float(gl_VertexID),2.);
 `+(e?`
 float q=fract(clock*1.119+p.y);
 float a=p.x*6.283;
 float r=p.z*(.019+.041*q);
 vec3 pos=vec3(-1.34+r*cos(a),3.46-3.769*q*q-.054*e,-7.82+r*sin(a));f=.15+.61*pow(p.z,4.);
 if(p.x<.2){pos=vec3(-1.34+.24*q*cos(a*5.),-.31+.62*q*(1.-q)*p.z-.041*e,-7.82+.24*q*sin(a*5.));f=.21;}
 `:`
 vec3 field=vec3(24.,11.,24.);
 vec3 pos=head+mod(p*field+vec3(-4.2,-8.7,.91)*clock-head,field)-field*.5;
 f=(.023+.077*p.z)*storm;
 // Droplet positions belong to the valley. Roof volumes keep interiors and the bridge dry.
 if((abs(pos.x+17.8)<5.39&&abs(pos.z+43.)<8.117&&pos.y<1.63)||
    (abs(pos.x-22.)<5.34&&abs(pos.z+49.)<8.17&&pos.y< -4.28)||
    (abs(pos.x+16.71)<3.342&&abs(pos.z+114.)<2.02&&pos.y<.82)||
    (pos.x<15.11&&pos.z>18.2&&pos.z<29.7&&pos.y< -1.53)||
    (pos.z>13.712&&pos.z<17.83&&pos.x>13.661&&pos.x<26.&&pos.y< -1.873))f=0.;
 pos+=vec3(-.069,-.144,.015)*e;
 `)+`
 gl_Position=projectionMatrix*modelViewMatrix*vec4(pos,1.);}`,fragmentShader:"varying float f;void main(){gl_FragColor=vec4(.69,.86,.88,f);}"}),r=new Ie.LineSegments(a,l);return r.frustumCulled=!1,r}async function m2(e){let t=e==="ward",[o,a,l,r,i,m]=await Promise.all([it(e+"5"),t?null:it("movement5"),t?null:it("meadow5"),t?null:it("grove5"),t?null:it("ranges5"),t?null:it("flora6"),...Ps[e].split(" ").map(Eo)]),B=new Ie.Group,n={},f={},c=t?null:wr();oe.mist.value=Ae.mist;function p(L,k,I=null){if(t||Yr(k,L),L==="Mast"){let S=k.attributes.position;for(let D=0;D<S.count;D++)Math.abs(S.getX(D)-15.85)<.4&&Math.abs(S.getZ(D)-17)<.37&&S.getY(D)<-2.44&&S.setY(D,-2.44)}if(L==="Conductor"){let{uv:S,position:D,normal:M}=k.attributes,F=new Map,R=U=>Math.round(S.getX(U)*44)*4+Math.round(S.getY(U));for(let U=0;U<D.count;U++){let G=R(U),N=F.get(G);N||(N=[0,0,0],F.set(G,N)),N[0]+=D.getX(U),N[1]+=D.getY(U),N[2]++}for(let U=0;U<D.count;U++){let[G,N,q]=F.get(R(U)),H=D.getX(U)-G/q,j=D.getY(U)-N/q,K=Math.hypot(H,j)||1;M.setXYZ(U,H/K,j/K,0)}}t||dr(k,L);let T=new Ie.Mesh(k,ks(L,t,Ae,k,I));T.name=L,t&&!T.material.transparent&&_e(T,.02,[2,0,1],24),!L.endsWith("Tree")&&(I&&(T.frustumCulled=!1),f[L]=T,B.add(T),!t&&!ln(L)&&!/^(Void|Heath|Settlement|Glass|Pane|Filament|Conductor)$/.test(L)&&c.add(T))}for(let L of o.meta.groups)p(L[0],fo(o,L));if(o.off!==o.bytes.byteLength)throw Error("Invalid geometry size");let s=t?null:wn(f),x=t?null:await Nr(a,p,s),g=t?null:tn(oe,s,x);g&&B.add(g.root);let v=u2(t);B.add(v);let w=t?null:xn(l,oe);if(!t){let{index:L,attributes:k}=f.Asphalt.geometry,I=k.position;o.meta.road=Array.from({length:901},(T,S)=>1e3*(I.getX(L.getX(Math.min(S,899)*84+(S===900?1:2)))+3.1));for(let T of["Loam","Scree"]){let{position:S,uv:D}=f[T].geometry.attributes;for(let M=0;M<S.count;M++){let F=-S.getZ(M),R=Math.min(899.99999,Math.max(0,(F+91)*900/271)),U=Math.floor(R),G=Co(o.meta.road[U],o.meta.road[U+1],R-U)*.001;D.setXY(M,F,S.getX(M)-G)}}}let d=t?null:vn(r,oe,Ae,s,c);t||(B.add(zs(Ae),d.holder,w.holder),x.advance(0,-1));let h=t?null:cn(B,f,c,x,i);t||(f.fleet.visible=!1);let A=g2(o.meta,t,x,s,d),b=t?null:rn(oe,s,A.center,m,Ae.groundcover);b&&B.add(b.group);let z=t?null:Zs(oe,s,A.center);z&&B.add(z.root);let Q=t?null:fs(d.anchors,s,A.center,oe);Q&&B.add(Q);let y=t?null:Ys(oe,s,A.center);y&&B.add(y);let u=new Ie.Group,C=new Ie.Group,E=new Ie.Group;if(!t){u.name="Upland",u.add(Bn(oe));for(let L of["Settlement","Limestone","Iron","Zinc","Oxide","Timber","Floor","Sage","Ivory","Filament","Pane","Canvas","Glass"])f[L]&&u.add(f[L]);for(let L of["salvia","scarp","steel"])E.add(f[L]);for(let L of[...d.holder.children])L!==d.banks&&C.add(L);B.add(u,E),d.holder.add(C),C.add($s(oe,s,A.center,Ae,c))}let P=!1;return{group:B,actors:f,rain:v,motion:x,grass:w,trees:d,verge:b,sun:c,swingNetwork:so,networkPoint:pr,faults:z,...A,elapsed:()=>oe.seconds5.value,setStage(L,k){if(!t&&!P&&k){for(let I of k)I.root.traverse(T=>{T.isMesh&&!T.material.transparent&&c.add(T,!0)});P=!0}t||(c.reset(),so(0,0),f.fleet.visible=!1),v.visible=t,oe.cloudEdge.value=L===2?-.54:-.053,oe.storm.value=oe.flash.value=oe.seconds5.value=0,oe.day.value=1,oe.circuit.value.set(1,1),oe.reflectionWeight.value=0},tick(L,k,I,T,S,D=!0,M,F,R,U){if(oe.head.value.copy(k),t)return;let G=ct(I,0,17),N=$(1.7,16.3,G);oe.seconds5.value=G,oe.age5.value=I,Q.visible=I>.6,oe.storm.value=N,oe.cloudEdge.value=-.312-.228*$(56,95,-k.z),oe.lightning.value=$(7.3,12.6,G)*(.349+.216*Math.sin(.61*T-.97)+.191*Math.sin(1.077*T)),oe.day.value=1-$(5.48,11.86,G);let q=(V,_)=>Math.exp(-(((I-V)/_)**2));if(oe.flash.value=Gr(G)*.528+.235*q(10.13,.66)+.185*q(13.37,.84)+.121*q(16.07,.312),I>17){let V=(I-17)%21.17;oe.flash.value=.374*Math.exp(-(((V-1.941)/.286)**2))+.12*Math.exp(-(((V-8.43)/1.12)**2))+.237*Math.exp(-(((V-14.66)/.548)**2))+.125*Math.exp(-(((V-15.34)/.25)**2))}let H=$(8.1,10.39,I),j=1-.63*Math.pow(Math.max(0,Math.sin(I*1.53)*Math.cos(I*.618)),26);oe.circuit.value.set(ra(G,0)+H*(.454+.041*Math.cos(I*1.41))*j,ra(G,1)+H*(.238+.037*Math.sin(I*1.88))),so(I,oe.clock.value),z.tick(I,oe.clock.value),y.visible=I>3.03&&k.z<32&&k.z>-153&&Math.abs(k.x)<31;let K=S>=0?Math.min(lo,S):-1;if(x.advance(I,K),h(I,K,k),f.fleet.visible=K>=0&&K<lo,f.Void.visible=G>1.02,v.visible=G>3.1,D){g.update(I,k);let V=(M==="pump"||M==="river")&&k.y<-3.18;u.visible=C.visible=b.group.visible=!V,E.visible=!V||I>.12&&I<25,w.update(k,V,F,L.xr.isPresenting,R,U,L),V||b.update(k,I,F)}(D||!oe.solarMap.value)&&c.render(L,k,G,T)}}}async function za(e){let t=e?"vale":"ward";return E1[t]||(E1[t]=m2(t).catch(o=>{throw delete E1[t],o})),await E1[t]}var h2={Cast:["slab",1,2.24,[1.04,1.061,1.018]],Wall:["slab",1,2.35,[.952,.964,.914]],Slab:["slab",2,2.57,[.71,.737,.735]],Pipe:["rust",3,1.37],Blue:["Steel",4,1.31],Girder:["rust",5,1.43],Iron:["rust",5,1.14],Galv:["paint",6,.874],Bolt:["rust",6,.34],Gneiss:["stone",7,1.92],Scarp:["schist",7,1],Reef:["plinth",7,1],Strand:["marl",7,1],Talus:["talus",7,1],Grate:["paint",8,.93],EdgeBar:["paint",6,.904],Step:["slab",9,1.34],Grip:["paint",5,.395],Needle:["paint",10,.32],Coal:["paint",10,.49],Ochre:["paint",11,.55],Placard:["metrology",12,.49],Dial:["metrology",13,.226],Window:["wall",14,1.27],Lens:["paint",14,.12],Bulb:["paint",15,.727],Small:["paint",16,.15],Water:["stone",17,1.04],Drop:["stone",18,.57],Froth:["stone",19,.475]},yn=`
uniform vec2 circuit;
#ifdef OUTCROP
uniform sampler2D veinSkin,veinN;
#endif
uniform float powerBus;
float salt(vec2 x){return texture2D(weather,x).g;}
vec3 haze(vec3 color,float d){
 float outDoor=smoothstep(9.2,16.,P.x);
 float v=1.-exp(-max(0.,d-1.)*mix(.006,.033,storm)*(.57+.43*outDoor));
 v+=(1.-v)*outDoor*smoothstep(9.,32.,d)*.176;
 vec3 airCol=mix(vec3(.435,.512,.535),vec3(.097,.125,.156)+.32*flash,storm);
 vec3 hazeLight=conduitAir(cameraPosition,P,powerBus)+torchAir(P,cameraPosition);
 return mix(color,airCol,v)+hazeLight;
}
float lampCone(vec3 p,vec3 n,vec3 center,vec3 scale){
 vec3 r=center-p;
 float d=.001+dot(r,r);
 return (.143+.857*max(0.,dot(n,r*inversesqrt(d))))/(.298+d*1.431)*exp(-dot(r*scale,r*scale));
}
float lampRef(vec3 p,vec3 R,vec3 target,float sharpness){
 vec3 d=target-p;
 return pow(sat(dot(R,normalize(d))),sharpness)/(1.+.093*dot(d,d));
}
`,v2=yn+Xr+ba+`
void main(){
 vec3 V=normalize(cameraPosition-P);float d=length(P-cameraPosition);
 vec3 g=normalize(N);if(dot(V,g)<0.)g=-g;
 vec2 uv0=U/repeatScale;
 vec3 face=normalize(cross(dFdx(P),dFdy(P)));
 vec3 dominant=abs(face);
 vec2 surfaceUV=dominant.y>max(dominant.x,dominant.z)?origin.xz:(dominant.x>dominant.z?origin.zy:origin.xy);
 // Long pipes take continuous samples around the whole circumference.
 // The three projections never use a split vertex or an unwrapped angle.
 vec2 wash=surfaceUV;
 float sideMask=1.-smoothstep(.21,.72,abs(face.y));
 vec3 ax=abs(g);ax*=ax;ax*=ax;ax/=max(.0001,dot(ax,vec3(1.)));
 #if defined(ROUND_STOCK) || defined(OUTCROP)
    wash=vec2(origin.x+.7071*origin.z,origin.y+.034*origin.x-.062*origin.z);
    sideMask=1.-smoothstep(.21,.72,abs(g.y));
 #else
    if(kind<2.5||abs(kind-9.)<.1){
       vec2 sector;
       // Shift a single texture field along each *plane*, never per face in a panel.
       sector=dominant.y>.9?vec2(1.329,3.761)*origin.y:(dominant.x>dominant.z?vec2(1.157,-.439)*origin.x:vec2(.844,-.217)*origin.z);
       wash+=sector;
       uv0=wash/repeatScale;
    }
 #endif
 vec2 fault=mat2(.861,.509,-.509,.861)*wash;
 #if defined(ROUND_STOCK) || defined(OUTCROP)
    fault=vec2(.831*origin.x-.412*origin.y+.502*origin.z,-.256*origin.x+.661*origin.y+.742*origin.z);
 #endif
 vec3 stains=texture2D(weather,wash*vec2(.315,.046)).rgb;
 vec3 mask=texture2D(weather,fault*.219).rgb;
 vec3 fine=texture2D(weather,fault*1.73).rgb;
 vec3 guide=texture2D(mist,fault*.871+mask.g*.026).rgb;
 float rivulets=texture2D(weather,wash*mix(vec2(.66,.581),vec2(1.14,.051),sideMask)+.077*stains.r).b;
 float rust=smoothstep(.31,.749,.71*mask.g+.405*fine.g+.137*guide.g-.073);
 #if defined(ROUND_STOCK) || (defined(OUTCROP) && !defined(SCANLEDGE))
    vec3 tile=origin/repeatScale;
    vec2 tx=tile.zy+vec2(-.123,.462),ty=tile.xz+vec2(.539,-.156),tz=tile.xy;
    vec3 A=texture2D(skin,tx).rgb*ax.x+texture2D(skin,ty).rgb*ax.y+texture2D(skin,tz).rgb*ax.z;
    vec3 bx=texture2D(relief,tx).rgb,by=texture2D(relief,ty).rgb,bz=texture2D(relief,tz).rgb;
    vec3 B=bx*ax.x+by*ax.y+bz*ax.z;
    vec3 mapped=vec3(0.,.5-bx.y,bx.x-.5)*ax.x+vec3(by.x-.5,0.,.5-by.y)*ax.y+vec3(bz.x-.5,.5-bz.y,0.)*ax.z;
    g=normalize(g+(mapped-g*dot(g,mapped))*1.46);
    B.xy=vec2(.5);uv0=fault;
 #else
    vec3 A=texture2D(skin,uv0).rgb,B=texture2D(relief,uv0).rgb;
 #endif
 vec3 albedo=A*tint;float metal=0.,rough=B.b,ao=1.;
 float green=0.,extra=0.,wetness=.47;
 vec2 micro=B.xy-.5;
 if(kind<2.5||abs(kind-9.)<.1){
    vec2 c=mix(surfaceUV,P.xz,step(.6,abs(face.y)));
    vec2 freq=kind>8.?vec2(1.86,1.3):vec2(.459,.631);
    vec2 gap=abs(fract(c*freq+vec2(.804,.392))-.5)/freq;
    vec2 pixel=max(vec2(.0012),fwidth(c));
    vec2 edge=vec2(1.)-smoothstep(vec2(.002),pixel+.006,gap);
    float joint=max(edge.x,edge.y)*(1.-smoothstep(5.,18.,d));
    vec2 ferrule=(fract(c*freq*2.+vec2(.332,.139))-.5)/freq;
    float depress=1.-smoothstep(.014,.021+.5*length(pixel),length(ferrule));
    float soaked=smoothstep(.435,.708,.37*mask.r+.51*stains.r+.265*rivulets-.054);
    float stripe=smoothstep(.439,.817,.41*soaked+.38*stains.b+.346*rivulets)*sideMask;
    float mineral=.257*guide.g+.153*fine.r;
    albedo=albedo*(.64+.487*mask.g+.26*mineral)*vec3(.975,.99,1.)*(1.-.43*joint-.23*depress);
    albedo*=1.-.42*soaked-.181*stripe;
    albedo+=vec3(.029,.024,.017)*smoothstep(.416,.584,rivulets)*soaked;
    micro+=.216*(guide.rg-.52)+.23*sign(fract(c*freq+vec2(.804,.392))-.5)*edge;
    wetness=.474+.415*soaked;
    if(kind<1.5&&sideMask>.2){
       // Unequal drip lines on opposing faces. Leaks originate at cold joints.
       vec3 etch=texture2D(weather,wash*vec2(2.821,.082)+stains.b*.026).rgb;
       vec2 p0=wash*vec2(.703,.054);
       float dampLine=texture2D(mist,p0+.034*stains.r).g;
       float threads=smoothstep(.484,.69,.297*dampLine+.319*etch.g+.423*stains.b+.113*guide.g);
       float weep=smoothstep(.571,.794,.451*etch.b+.244*fine.g+.27*guide.r+.156*mask.b)*smoothstep(.334,.741,dampLine);
       float seam0=1.-smoothstep(.0,.033+.063*guide.r,gap.y);
       float splash0=1.-smoothstep(.073,.254+.112*guide.g,abs(P.y+6.157));
       albedo*=1.-.24*threads-.17*seam0*stains.b-.203*splash0;
       albedo+=vec3(.18,.183,.162)*weep*(.268+threads);
       wetness=clamp(wetness+.259*threads+.123*splash0,.0,1.);
       micro+=vec2(.09,.044)*(etch.gr-.5);
    }
    green=abs(kind-9.)<.1?.075:.68*smoothstep(.42,.774,.226*stains.g+.353*mask.g+.249*guide.b+.231*stripe);
 }else if(kind<6.5){
    float chips=smoothstep(.41,.667,.296*A.r+.494*stains.r+.34*fine.r+.22*mask.g+.17*guide.b-.076);
    float run=smoothstep(.401,.637,rivulets*.329+stains.g*.29+.27*mask.r+.18*fine.b);
    vec3 oxide=mix(vec3(.098,.051,.027),vec3(.371,.154,.063),sat(.759*A.r+.48*rivulets));
    vec3 zinc=vec3(.375,.385,.367)*(.387+.52*B.b+.313*guide.r+.16*fine.g);
    if(kind<3.5){
      vec3 copper=mix(vec3(.057,.108,.107),vec3(.234,.349,.311),smoothstep(.27,.662,mask.r*.433+stains.r*.326+guide.g*.317));
      float etch=smoothstep(.28,.784,.276*guide.g+.472*stains.r+.53*fine.g-.17*B.b);
      float salt=mix(.496,1.,etch);
      albedo=mix(copper*vec3(1.16,1.111,1.04),oxide,.531*chips*run+.094*rust)*(.657+.517*A.g+.386*fine.r);
      albedo*=mix(.616,1.265,salt);
      albedo+=vec3(.11,.137,.095)*smoothstep(.589,.751,.354*fine.b+.395*mask.g+.394*guide.g);
      micro+=.218*(fine.gb-.5);
      metal=.653;rough=.572-.256*run;
      albedo*=.912+.181*run;
    }else if(kind<4.5){
      ${Ss}
    }else if(kind<5.5){
      float ironOx=smoothstep(.234,.822,.469*chips+.219*rust+.373*guide.g+.123*stains.r);
      albedo=mix(zinc*.451,oxide*.692,ironOx)*(.641+.744*A.g+.319*fine.b+.24*guide.r);
      micro+=.183*(guide.gr-.5);
      metal=.782-.239*ironOx;rough=.407+.116*ironOx;
    }else{
      albedo=mix(zinc,oxide,.26*chips+.13*rust);metal=.813;rough=.377;
    }
    micro+=.18*(fine.rg-.5);
 }else if(kind<7.5){
    #ifdef OUTCROP
    // Photo-sampled host rock plus a second, metre-scaled lithology.
    // Continuous across adjoining stones even where their UV islands differ.
    vec3 tile2=P*.797+.048*mask;
    vec3 lichen=texture2D(detail,tile2.zy).rgb*ax.x+texture2D(detail,tile2.xz).rgb*ax.y+texture2D(detail,tile2.xy).rgb*ax.z;
    vec3 mx=texture2D(nDetail,tile2.zy).rgb;
    vec3 my=texture2D(nDetail,tile2.xz).rgb;
    vec3 mz=texture2D(nDetail,tile2.xy).rgb;
    vec3 m0=ax.x*vec3(.0,.5-mx.g,mx.r-.5)+ax.y*vec3(my.r-.5,.0,.5-my.g)+ax.z*vec3(mz.r-.5,.5-mz.g,.0);
    float reliefR=dot(ax,vec3(mx.b,my.b,mz.b));
    // Hairline fissures and water tracks are related to a common rock dip.
    // Cross-bedding follows a lower frequency tilt through all three projections.
    float dip=P.y-.253*P.z+.168*P.x+.103*mask.r+.014*fine.r;
    vec2 cleavage=vec2(P.z-.271*P.x+dip*.071,-dip*1.803)*.478;
    vec3 layer=texture2D(veinSkin,cleavage).rgb;
    vec3 cleavageN=texture2D(veinN,cleavage).rgb;
    float vein=clamp(.93+6.13*(layer.r-.209),.244,1.664);
    float grain=dot(lichen,vec3(.274,.521,.205));
    float value=dot(A,vec3(.297,.531,.172));
    float slope=smoothstep(-.24,.832,g.y);
    float joint=smoothstep(.28,.71,.41*guide.r+.32*fine.g+.381*mask.g);
    float foot=-6.852+.154*sat((31.975-P.z)/15.411)+(1.-smoothstep(16.26,16.78,P.z))*1.205+(1.-smoothstep(11.596,11.948,P.z))*.552+(1.-smoothstep(8.203,8.56,P.z))*.701;
    float wrack=1.-smoothstep(.09,.58,P.y-foot+.206*(fine.r-.5));
    // Retain the cracks and grain in the scan. Cool the iron-rich sets to
    // weathered shale with narrow highlights on lit quartz and dark wet toes.
    #ifdef SCANLEDGE
       vec3 slate=mix(vec3(value),A, .42);
       #ifdef CLIFF
          slate*=vec3(.848,.889,.934);
       #elif defined(REEFACE)
          slate*=vec3(.682,.714,.861);
       #else
          slate*=vec3(.901,1.013,1.112);
       #endif
       slate*=clamp(.98+1.34*(grain-.323),.413,1.63);
       slate=max(vec3(.029),slate*1.132-.028);
    #else
       vec3 slate=mix(vec3(.871,.933,.989),vec3(1.11,1.,.829),.49*mask.r)*(.581*value+.432*grain);
       slate=max(vec3(.029),slate*1.23-.12);
    #endif
    float verdure=smoothstep(.019,.121,lichen.g-lichen.b-.156*max(.0,lichen.r-lichen.g));
    float nursery=.39*mask.r+.29*stains.b+.193*fine.g+.241*joint+.591*slope+.325*verdure;
    float roots6=smoothstep(.024,.76,vLightUV.y);
    float matGrowth=smoothstep(.93,1.247,nursery+roots6*(.223+.316*mask.r))*(1.-wrack);
    vec3 moss=mix(vec3(.042,.054,.019),vec3(.297,.311,.141),sat((grain-.153)*2.54));
    moss*=.555+.61*fine.r+.34*verdure;
    vec3 calcite=vec3(.093,.099,.08)*smoothstep(.468,.633,grain)*joint;
    // The open side faces the river. Ambient light from this strip of sky
    // defines fracture edges even in the mountain's broad shadow.
    float run0=smoothstep(.29,.71,rivulets*.443+stains.g*.57);
    float band=1.-smoothstep(.0,.17,abs(fract(dip*3.302+mask.r*.24)-.5));
    albedo=mix(slate*mix(1.,vein,.669+.331*ax.x)+calcite,moss,matGrowth*.903);
    albedo*=.957+.177*band*joint-.236*run0;
    albedo+=vec3(.088,.085,.087)*smoothstep(.301,.433,layer.r)*(1.-matGrowth);
    albedo*=.854+.149*joint+.163*guide.r;
    #ifdef REEFACE
       albedo*=vec3(.791,.843,.796);
    #endif
    vec3 log0=P-vec3(22.97,-3.269,22.08),trunk=vec3(-2.25,-3.803,2.663);
    float contact=length(log0-trunk*sat(dot(log0,trunk)/dot(trunk,trunk)));
    albedo*=.36+.64*smoothstep(.078,.483,contact);
    float detritus=smoothstep(.128,.742,roots6*(.73+.622*fine.g));
    vec3 peat=mix(vec3(.074,.066,.036),vec3(.171,.122,.079),guide.r);
    albedo=mix(albedo,peat,detritus*(.141+.222*joint));
    ao*=1.-roots6*(.28+.25*mask.g);
    wetness=clamp(.542+.44*wrack+.24*rivulets-.187*matGrowth,.15,1.);
    albedo*=1.-.384*wrack;
    rough=.61*B.b+.33*reliefR-.293*wrack+.182*matGrowth;
    g=normalize(g+(m0-dot(g,m0)*g)*(1.426+.57*matGrowth));
    g=bumpNormal(g,cleavage,cleavageN.xy,.426+ax.x*.65);
    #endif
 }else if(kind<8.5){
    vec2 G=P.xz*vec2(27.,12.3);
    vec2 cell=fract(G)-.5;
    vec2 fw=clamp(fwidth(G)*.61,.003,1.);
    vec2 bars=smoothstep(vec2(.457,.468)-fw,vec2(.465,.477)+fw,abs(cell));
    float rail=max(bars.x,bars.y),weight=smoothstep(.16,.63,max(fw.x,fw.y));
    rail=mix(rail,.228,weight);
    vec2 under=abs(fract(G-V.xz*vec2(.816,.389)/max(.245,V.y))-.5);
    float wall=1.-smoothstep(.022,.444,abs(dot(cell-under,vec2(.8,.2))));
    float slot=(.92-.72*wall)*(.479+.445*guide.g);
    ao=mix(.35+.496*slot,.974,rail);
    albedo=mix(vec3(.081,.072,.063),vec3(.282,.265,.237),rail)*(.76+.49*stains.b);
    metal=.869;rough=.28;extra=rail;
    albedo*=1.273+slot*.247;
    micro+=.49*sign(cell)*bars*(1.-weight);
    uv0=P.xz;
 }else if(kind<10.5)albedo=vec3(.034,.037,.039)*(.657+mask.r);
 else if(kind<11.5){
    albedo=vec3(.539,.222,.057)*(.412+.713*mask.r);
    rough=.218;metal=.14;
 }
 else if(kind<13.5){
    ${Is}
 }else if(kind<14.5){
    ${Fs}
    float streak=texture2D(weather,wash*vec2(1.3,.008)).g;
    float glass=pow(1.-sat(dot(g,V)),3.);
    float smudge=smoothstep(.24,.742,.38*guide.g+.48*fine.g+.13*streak);
    gl_FragColor=vec4(vec3(.392,.446,.435)*(.36+.42*day+glass*.32)+.173*flash,clamp(.064+.196*smudge+.417*glass,.04,.849));return;
 }else{
    gl_FragColor=vec4(mix(vec3(.141,.127,.111),vec3(1.,.901,.712),powerBus)*((kind>15.5)?.91:1.27),1.);return;
 }
 float tintMeter=0.;
 ${Rs}
 if(green>.001){
    vec3 moss=mix(vec3(.064,.083,.033),vec3(.311,.342,.151),sat(.167*guide.g+.476*mask.g+.536*fine.g));
    albedo=mix(albedo,moss,green*.934);
    micro+=.42*(fine.gr-.47)*green;
 }
 vec3 n=bumpNormal(g,uv0,micro+.5,kind>=6.5&&kind<7.5?1.202:.704);
 float cover6=rainOpen(P+g*.126)*smoothstep(3.13,10.036,P.x);
 float drop6=.0;
 vec4 coat6=rainCoat(P,g,n,uv0*min(2.41,repeatScale),.764-.538*metal,cover6,d,drop6);
 n=coat6.xyz;
 albedo*=1.-coat6.w*(.373-.19*metal);
 wetness=mix(wetness,.97,coat6.w);
 rough=mix(rough,.132,coat6.w);
 vec3 R=reflect(-V,n);
 float light=localBeam(P);
 if(kind>11.5&&kind<13.5)light=light/(1.+light*.992);
 if(kind>3.5&&kind<4.5)light=light/(1.+.51*light);
 if((kind>2.5&&kind<3.5)||(kind>4.5&&kind<6.5))light=light/(1.+.289*light);
 vec3 E=gi();
 float shade=sqrt(E.x);
 float sky=smoothstep(5.34,16.5,P.x);
 float nearDoor=exp(-.55*sq(P.z-25.67)-.15*sq(P.x-14.95));
 shade=max(shade,.266*nearDoor);
 float daylight=day*sky*pcfSun(P,g);
 float ao0=sat(ao*(.294+.706*E.z));
 if(kind>12.5&&kind<13.5)ao0=.913+.079*guide.b;
 vec3 dome=mix(vec3(.856,.964,1.073),vec3(.186,.244,.304),storm);
 dome*=.063+1.11*shade;
 dome+=daylight*vec3(.536,.494,.424)*sqrt(max(0.,dot(n,solar)));
 dome+=vec3(.031,.053,.06)+flash*sky*.53;
 vec3 lantern=mix(vec3(1.,.554,.256),vec3(1.,.712,.485),1.-smoothstep(9.95,13.7,P.x))*powerBus;
 float energy=sqrt(max(.0,E.g/1.65));
 float lamps=1.834*energy;
 float room=step(9.952,P.x)*(1.-smoothstep(14.71,15.25,P.x))*smoothstep(18.63,19.54,P.z)*(1.-smoothstep(28.88,29.576,P.z));
 float damp=exp(-sq((P.z-16.31)*.294)-sq((P.x-15.8)*.64));
 float cabinet=exp(-sq((P.z-21.711)*.417)-sq((P.x-14.7)*.611));
 if(kind>12.5&&kind<13.5){dome+=vec3(.367,.355,.302)*(.42+.61*day);lamps+=.225;}
 lamps+=room*(.314+.509*cabinet)+.426*damp+.137*cabinet;
 dome+=vec3(.079,.088,.098)*mix(.34,1.,day)*(damp+cabinet);
 vec3 a=vec3(15.301,-3.245,16.33),b=vec3(15.097,-2.88,25.61),c=vec3(13.21,-2.73,21.679);
 lamps+=.11*lampCone(P,n,a,vec3(.13,.21,.23))+.11*lampCone(P,n,b,vec3(.23,.22,.191));
 float inv=1.-sat(dot(n,V));
 float gloss=.133+pow(inv,3.46)*.83;
 vec3 col=albedo*ao0*(dome+lantern*lamps+light*vec3(1.37,1.29,1.217));
 vec3 bounce=mix(vec3(.125,.149,.149),vec3(.461,.521,.575),smoothstep(.01,.84,R.y));
 col+=bounce*gloss*(.186+.446*metal)*shade*(.34+.69*day);
 float pick=mix(91.,23.,sat(rough))*(.84+.392*metal);
 vec3 flatR=reflect(-V,g);
 float halo=lampRef(P,R,a,pick)+lampRef(P,R,b,pick)+lampRef(P,R,c,pick)*.648;
 halo+=lampRef(P,R,vec3(12.68,-2.68,27.24),pick)+lampRef(P,R,vec3(1.9,-3.52,27.52),pick);
 col+=lantern*(.217+.529*metal+.674*extra)*halo*(.34+gloss)*(.34+1.658*energy);
 vec3 low=vec3(15.247,-3.224,16.303),tall=vec3(14.621,-3.45,21.721);
 float shine=lampRef(P,flatR,low,52.)+.43*lampRef(P,flatR,b,88.)+.51*lampRef(P,flatR,tall,36.);
 col+=lantern*(.099+.418*extra)*lampRef(P,R,a,8.)*wetness;
 col+=lantern*(.254+.911*extra+.158*metal)*(1.83*shine+.105*damp)*(.39+.963*gloss)*(.521+.825*fine.g);
 if(kind>7.5&&kind<8.5){
    // A wet, broken reflection, stretched parallel to the drainage grooves.
    float stripe=exp(-sq((P.x-15.87+.119*guide.g)*3.27)-sq((P.z-18.26)*.303));
    float speck=extra*.71+.18+.44*guide.r+.53*(fine.g-.536);
    col+=lantern*stripe*speck*.638;
 }
 col+=ao*lantern*room*(.054+.101*max(0.,dot(n,normalize(c-P))))*(1.-.16*mask.r);
 col+=vec3(1.,.934,.814)*pow(sat(dot(R,solar)),43.)*daylight*(.058+.23*metal)*wetness;
 ${Zr}
 if(coat6.w>.001)col+=clearWater(P,n,V,coat6.w,drop6,rough,daylight,light,.14+.86*shade)*(.912-.213*extra);
 col+=ao*light*(vec3(.051,.047,.043)+(kind>11.5?.097:.307)*pow(sat(dot(R,normalize(lamp-P))),63.));
 
 ${Ns}
 #ifdef OUTCROP
    vec3 rim=reflect(-V,n);
    float airlight=smoothstep(-.31,.69,rim.y+.12*(guide.r-.5));
    float wetR=mix(.44,1.,wetness)*(1.-.516*sat(rough));
    float cavern=smoothstep(-.213,1.,dot(n,normalize(vec3(-.577,.718,-.506))));
    float sheet=.683*rivulets+.239*stains.r+.209*guide.r;
    float wetCatch=smoothstep(.373,.648,sheet)*smoothstep(.11,.73,n.y+.092);
    col*=.79+.227*cavern;
    col+=vec3(.937,.969,1.)*albedo*(.714*cavern+.233*wetCatch)*shade*day;
    col+=vec3(.135,.152,.174)*wetCatch*wetR*shade*day;
    col+=vec3(.459,.477,.514)*gloss*(.147+.893*airlight)*wetR*shade*(.122+1.135*day);
    col+=vec3(.764,.917,1.)*daylight*pow(sat(dot(rim,solar)),12.)*wetR*.216;
 #endif
 float L=length(P-a);
 col+=lantern*powerBus*.211/(1.+6.99*L*L);
 if(kind>11.5&&kind<13.5)col*=.988/(1.+.496*max(0.,dot(col,vec3(.21,.71,.08))-.285));
 gl_FragColor=vec4(film(haze(col,d)),1.);
}`,B2=yn+`
uniform sampler2D nearBank;
void main(){
 float t=clock+.113*seconds5;
 vec3 view=normalize(cameraPosition-P);float d=length(P-cameraPosition);
 float q=U.x;
 vec2 st=vec2(q,P.z);
 float drift=.064*sin(q*1.391+.514*P.z-2.119*t)+.028*cos(5.21*P.z-t*1.983);
 vec3 g=texture2D(weather,st*vec2(.32,.216)-vec2(0.,t*.29)).rgb;
 vec3 b=texture2D(weather,(st+vec2(.19*g.b,drift))*vec2(.436,.633)-vec2(.017,.946)*t).rgb;
 vec3 w=texture2D(weather,(st+.15*b.xy)*vec2(1.75,2.74)-vec2(.046,1.987)*t).rgb;
 float foam=0.;
 float glint=0.;
 vec3 hazeBase=vec3(.573,.673,.686);
 vec3 c;
 if(kind>18.5){
   foam=.92; c=vec3(.784,.859,.883)*(.68+.655*w.r);
 }else if(kind>17.5){
   vec2 curtain=vec2(U.x+.113*(g.g-.517),U.y);
   float a=texture2D(weather,curtain*vec2(1.47,.225)-vec2(.027,.503)*t).r;
   float strand=texture2D(weather,curtain*vec2(5.13,.64)-vec2(.012,1.445)*t).g;
   float bubbles=texture2D(mist,curtain*vec2(9.71,3.)-vec2(.041,5.327)*t).b;
   foam=smoothstep(.31,.79,.36*a+.38*strand+.192*bubbles+.281*U.y);
   c=mix(vec3(.104,.175,.188),vec3(.846,.888,.877),foam)*(.64+.161*strand+.27*bubbles);
 }else{
   vec2 off=.483*(g.rg-.5)+.337*(b.rg-.5)+.14*(w.rg-.5);
   vec3 n=normalize(vec3(off.x,1.,off.y+.023));
   vec3 ray=reflect(-view,n);
   float fresnel=pow(1.-sat(dot(view,n)),3.);
   float key=1.-smoothstep(13.51,14.16,P.z)+smoothstep(17.39,18.127,P.z);
   float sheen=.329+.361*smoothstep(-.14,.281,ray.y);
   float splash=0.;
   vec3 z=P.z-vec3(16.751,11.92,8.54);
   z=z+drift+.344*(g.g-.462);
   vec3 t0=exp(-abs(z)*2.189)*smoothstep(-.289,.079,z);
   vec3 t1=exp(-abs(z)*.471)*smoothstep(-.3,.02,z);
   splash=dot(t0,vec3(1.334,1.,1.21))+.416*dot(t1,vec3(1.));
   vec2 bankUV=(P.xz-vec2(17.,4.))/vec2(8.,28.);
   float edgeD=texture2D(nearBank,bankUV).r;
   float trail=texture2D(nearBank,bankUV+vec2(.006*(w.r-.51),-.026-.006*drift)).r;
   float wake=(1.-smoothstep(.18,.73,trail))*(.7+.3*g.b);
   float band=1.-smoothstep(.007,.394,edgeD+.131*(b.g-.57));
   splash+=.177*wake;
   float edge=.683*band+.651*splash;
   float currentFoam=.863*max(max(t0.x,t0.y),t0.z);
   float threads=1.-smoothstep(.032,.171,abs(b.r-.48+g.r*.32-.16));
   foam=smoothstep(.475,.81,.25*g.r+.39*w.g+.06*b.b+.234*threads+.678*edge);
   c=mix(vec3(.047,.123,.138)*(.677+.58*g.r),vec3(.366,.481,.524)*(.67+.41*b.g),(.23+.67*fresnel)*sheen);
   c=mix(c,vec3(.843,.886,.891)*(.611+.278*w.r+.227*b.r),foam);
   glint=pow(sat(dot(ray,solar)),127.);
   c*=.68+.351*key;
   c+=vec3(.084,.091,.101)*currentFoam;
   c=mix(c,vec3(.045,.092,.094),(.426-.281*foam)*(1.-smoothstep(.003,.27,edgeD)));
   c+=vec3(.097,.106,.102)*wake*threads;
   c+=vec3(.116,.119,.123)*pow(1.-sat(dot(view,n)),2.6)*g.r*sheen;
   c+=vec3(1.,.63,.241)*lampRef(P,ray,vec3(15.317,-3.225,16.36),12.)*powerBus;
 }
 float sun=pcfSun(P,vec3(0,1,0))*day;
 float overpass=smoothstep(13.57,14.49,P.z)*(1.-smoothstep(17.46,18.332,P.z));
 c*=1.-.357*overpass;
 c*=mix(vec3(.788,.896,.942),vec3(.174,.244,.296),storm)+flash*.79+sun*.156;
 c+=.554*sun*glint+.619*localBeam(P)*(.211+.42*foam);
 gl_FragColor=vec4(film(haze(c,d)),1.);
}`,w2=bo.replace(" gl_Position=projectionMatrix",`
  float t=clock+.113*seconds5;
  float w=sin(P.x*4.89+P.z*.713-t*5.1)+.51*cos(P.z*6.01-P.x-t*7.);
  #ifdef RAPIDS
     P.z+=.022*U.y*w;P.y+=.017*w*(.54+U.y);
  #elif defined(FOAM)
     P.y+=.058*w;P.z+=.044*w;
  #else
     P.y+=.021*w;
  #endif
  gl_Position=projectionMatrix`),Pa;async function x2(e){var g,v,w,d;let[t,o,a]=await Promise.all([it("works5"),it("habitat6"),it("shore6"),Eo("worksLight"),Eo("Steel"),Eo("nSteel"),e,...["schist","nschist","marl","nmarl","talus","ntalus","lichen","nlichen","plinth","nplinth","vein","nvein","frond","sedge"].map(h=>Eo(h))]),l=new Pe.DataTexture(new Uint8Array(a.bytes.buffer,a.off),256,896,Pe.RedFormat,Pe.UnsignedByteType);l.wrapS=l.wrapT=Pe.ClampToEdgeWrapping,l.minFilter=l.magFilter=Pe.LinearFilter,l.needsUpdate=!0;let r=new Pe.Group,i={},m={},B={value:1};(g=Ae).dispatch??(g.dispatch=Qs()),(v=Ae).paperwork??(v.paperwork=bs()),(w=Ae).metrology??(w.metrology=Ls());let n=[];for(let h of t.meta.groups){let[A,b]=h[0].split("_"),z=fo(t,h),Q=["annex","approach","east","refuge","terrace","service"].includes(A),[y,u,C,E=[1,1,1]]=Q?As[b]:h2[b],P={};if(z.attributes.bakeUV&&(P.LIT=1),Z&&(P.SIMPLE_PCF=1,P.MOBILE=1),!i[A]){let T=i[A]=new Pe.Group;T.name="work_"+A,r.add(T)}!Q&&u===7&&(P.OUTCROP=1,b!=="Gneiss"&&(P.SCANLEDGE=1),b==="Scarp"&&(P.CLIFF=1),b==="Reef"&&(P.REEFACE=1)),b==="Lens"&&(P.METER_GLASS=1),!Q&&b==="Blue"&&(P.BLUE_PAINT=1),!Q&&u>=3&&u<=6&&u!==4&&(P.ROUND_STOCK=1);let L=u>=17;u===18&&(P.RAPIDS=1),u===19&&(P.FOAM=1);let k=m[d=(Q?"extension_":"")+b]??(m[d]=se({defines:P,uniforms:{...oe,kind:{value:u},powerBus:B,skin:{value:Ae[y]},relief:{value:Ae["n"+y]||Ae.nslab},weather:{value:Ae.field},nearBank:{value:l},veinSkin:{value:Ae.vein},veinN:{value:Ae.nvein},detail:{value:b==="Blue"?Ae.rust:Ae.lichen},nDetail:{value:b==="Blue"?Ae.nrust:Ae.nlichen},staticLight:{value:Ae.worksLight},repeatScale:{value:C},tint:{value:new Pe.Vector3(...E)},utility:{value:0}},vertexShader:L?w2:b==="Needle"?bo.replace("void main(){",ba+`
void main(){`).replace(" deform(p,n,style,origin);",Ds+`
 deform(p,n,style,origin);`):bo,fragmentShader:Ho+et+x1+(Q?ys:L?B2:v2),transparent:u===14,depthWrite:u!==14,side:Q||u===14||u===6?Pe.DoubleSide:Pe.FrontSide})),I=new Pe.Mesh(z,k);I.name=h[0],A==="bank"&&u===7&&_e(I,.08,[2,0,1],b==="Gneiss"?23:9),i[A].add(I),!L&&u!==14&&(u<15||b==="Cot")&&A!=="passage"&&A!=="hatch"&&n.push(I)}let f=Us(i,oe),c=Gs(oe);i.channel.add(c);let p=Js(oe);i.bank.add(_e(p,2.26,[2,0,1],20));let s=Hs(o,Ae,oe);i.bank.add(s);let x=[[i.hatch,-5.099,27.5,-6.16,-1.55],[i.blue,15.2,25.67,-5.62,1.73]];return{group:r,parts:i,culled:n,doors:x,update(h,A,b,z){let Q=A==="ward"||A==="passage"||A==="pump",y=A==="ward",u=h.distanceToSquared(b2),C=(h.x+17.8)**2+(h.z+43)**2,E=C<1521&&!Q,P=C<3025&&!Q,L=Q||A==="river"||A==="stairs"||u<4489&&A==="road",k=(h.x-22)**2+(h.z+49)**2,I=(h.x+17.4)**2+(h.z+114)**2;if(i.east.visible=k<41**2&&!Q,i.terrace.visible=k<53**2&&!Q,i.refuge.visible=I<47**2&&!Q,i.service.visible=I<59**2&&!Q,r.visible=L||P||i.terrace.visible||i.service.visible,i.annex.visible=E,i.approach.visible=P,!r.visible)return;f(h),i.passage.visible=i.hatch.visible=Q||A==="river"&&h.z>17.29,i.pump.visible=i.blue.visible=L&&(!y||h.x>-8.85);let T=L&&(!Q||h.x>8.189);for(let S of["walk","bridge","bank","channel","stairs"])i[S].visible=T;p.visible=s.visible=u<1936,c.visible=u<961,A==="road"&&u>1156&&(i.channel.visible=!1,i.walk.visible=!1,i.blue.visible=!1),B.value=.419+.581*oe.circuit.value.x;for(let[S,D,M,F,R]of x){let U=Math.hypot(h.x-D,h.z-M,(h.y-F-1.31)*.37),G=1-$(.963,1.866,U),N=1-Math.exp(-z*13.41);S.position.z+=(G*R-S.position.z)*N,U<.687&&(S.position.z=R)}}}}var b2=new Pe.Vector3(16.45,-4.49,18.347);function Qn(e){return Pa??(Pa=x2(e).catch(t=>{throw Pa=null,t}))}import*as ut from"./lib/three.module.min.js";var Me={cloth:0,suede:1,tip:2,piping:3,grip:4,brass:5,scotch:6,wool:7,thread:8,steel:9,lens:10},{cos:Oo,sin:Wo,PI:Cn}=Math,En=(e,t)=>Math.sign(e)*Math.pow(Math.abs(e),t),Mn=[[-32.1,-33,37.5,22.3,79.5,10.84,-.061],[-9.4,-36,39.2,25.9,85.7,11.05,-.013],[12.6,-33,37.6,24.5,80.9,10.52,.044],[33.1,-25,30.1,19.2,65.2,9.73,.108]],Ta=[0,0,0,0],La=new Map,Ia={count:{value:0},space:{value:0}};function A2(e){if(La.has(e))return La.get(e);let t=[],o=[],a=[],l=[],r=Ta;function i(c,p,s,x,g,v,w){return t.push(c,p,s),o.push(...r),a.push(x,g,v,w),t.length/3-1}function m(c,p,s,x=.8,g=0,v=0){let w=t.length/3,d=0,h;for(let[A,b,z,Q,y,u=1]of c){for(let C=0;C<p;C++){let E=2*Cn*C/p+g,P=En(Oo(E),x),L=En(Wo(E),x),k=i(b+Q*P,z+y*L+Q*P*v,A,s,u,P,L);if(d){let I=C===p-1?k+1-p:k+1;l.push(k-p,k,I,I,I-p,k-p)}}h=t.length/3-p,d++}for(let A=1;A<p-1;A++)l.push(w,w+A,w+A+1,h,h+A+1,h+A)}function B(c,p){for(let s=0;s<c.length;s++){let[x,g,v,w,d,h=1]=c[s],A;for(let b of[-1,0,1]){let z=i(x+b*w,g+(b===0?d:0),v,p,h,b,0);b===-1&&(A=z),s&&z>A&&l.push(z-4,z-3,z,z-4,z,z-1)}}}function n(c,p,s,x,g,v,w,d=18){let h=t.length/3;for(let[b,z,Q]of[[-.36,1,.61],[.77,1,.88],[1,.86,1],[1,.351,1]])for(let y=0;y<d;y++){let u=2*Cn*y/d,C=Oo(u)*z,E=Wo(u)*z,P=i(c+x*C,p+b*v,s+g*E,w,Q,C,E);if(P>=h+d){let L=y===d-1?P+1-d:P+1;l.push(P-d,P,L,L,L-d,P-d)}}let A=t.length/3-d;for(let b=1;b<d-1;b++)l.push(A,A+b+1,A+b)}m([[65,3,0,34,23,.58],[50,2,0,36,23,.83],[41,1,0,35,22,.62],[34,0,0,36,23,.73],[24,-1,-1,41,24],[11,-2,-2,45,24.3],[0,-1,-2,47.52,24],[-14,.3,-1.26,48.18,23.2],[-22,.6,-1,47.83,21.7],[-27,.1,-1,45,20.1,.9],[-33,-5,-1,39.7,17.35,.84],[-38,-11,-2,31.5,13.43,.69],[-41,-12,-2,27.7,10.1,.52]],32,Me.cloth,.786,0,-.044),m([[33,-14,-6,17,12,.573],[20,-18,-9,22,16],[3,-21,-12.4,23,16.64],[-12,-20,-13.2,21,15],[-23,-16,-14,15,9,.61]],18,Me.suede,.818),m([[22,21,-10,14,10,.68],[7,24,-12,18.2,13.1],[-13,24,-12.8,19.4,12.7],[-26,16,-10,21,7.85,.52]],16,Me.grip),r=[5,0,0,0],m([[27,-28,-6,8,13,.5],[22,-33,-6.4,10,16],[12,-38,-7,12,15],[7,-43,-7,11.4,14],[-2,-48,-8,13,14.81],[-9,-52,-9,13.6,14.7],[-13,-53,-9,12.4,13.2,.73],[-15,-54,-9,13,13.3,.95],[-24,-56,-10,12.84,13.72],[-32,-57,-11,12,12.46],[-44,-55,-13,9.9,9.1]],16,Me.suede,.842),m([[-26,-56,-10,12.9,13.8,.619],[-28,-56,-10.6,13.26,14],[-31,-56.5,-11,12.93,13.67],[-39,-56,-11.411,12.47,12.68],[-48,-54,-13,10.59,10.79],[-53,-53,-13,7.17,6.77],[-55.2,-52,-13,2.77,2.44]],18,Me.tip,.834),r=Ta,Mn.forEach(([c,p,s,x,g,v,w],d)=>{r=[d+1,p,s,x];let h=(y,u=1,C=1,E=0)=>[p-y,c+y*w,E-Math.abs(c)*.043,v*u,1.136*v*u,C];m([h(-15,.863,.71),h(-5,1.025,.71),h(3,1.049,.87),h(10,1.024),h(s*.59,.966),h(s-6,.898),h(s-3,.939,.89),h(s,.927,.752),h(s+3,.987,.96),h(s+8,.914),h(s+x-4,.818),h(s+x+4,.78,.76)],16,Me.cloth,.805),m([h(s+x-6,.858,.74),h(s+x-4.5,.901),h(s+x-2,.846),h(s+x+3,.847),h(g-11,.837),h(g-7,.801),h(g-4,.704),h(g-1.36,.512),h(g,.226)],16,Me.tip,.815),m([h(s+x-6.8,.851,.81),h(s+x-5.8,.897),h(s+x-4.6,.887,.872)],16,Me.piping,.756);let A=v*1.13-Math.abs(c)*.043;for(let y of[s-4.5,s-1,s+2.5])B([[c+y*w,A*.556,p-y+1.66,v*.763,A*.25,.611],[c+y*w,A*.712,p-y,v*.696,A*.411],[c+y*w,A*.553,p-y-1.66,v*.772,A*.221,.756]],Me.grip);B([[-8,.75,18],[0,.843,16.7],[5,.794,12.45],[12,.782,11.94],[s-9,.684,10.89],[s-6,.46,9]].map(([y,u,C])=>[c+y*w,C-.046*Math.abs(c),p-y,v*u,1.661]),Me.suede);for(let y of[-1,1])B([[6,1.02],[11,1.01],[s-7,.937],[s-2,.951],[s+4,.955],[s+x-7,.857]].map(([u,C])=>[c+u*w+v*.79*C*y,v*.868*C-.043*Math.abs(c),p-u,.765,.522]),Me.piping);r=Ta;let b=1-.055*Math.abs(d-1),z=20.774-.146*Math.abs(c)-.043*c,Q=[[p+18,.47,.63],[p+14,.842,.73],[p+8,1.03,.98],[p+1,.965,1.041],[p-3,.738,.94],[p-5,.515,.59]];m(Q.map(([y,u,C])=>[y,c*.949,z-1.4,10.56*u*b,7.22*C]),14,Me.suede,.748);for(let y of[-1,1]){let u=[];for(let C=0;C<6;C++){let E=C/5,P=c*(.714+.226*E)+y*4.834,L=24*(1-E)+(p+10)*E,k=22.24-.036*c-Math.pow(Math.abs(P)/46,2.63)*11.325-1.36*E;u.push([P,k,L,.636,.549])}B(u,Me.piping)}}),m([[105,3,-.7,41,31,.296],[104,3,-.7,44.7,33.2,.747],[100,3,-.7,45,33.58],[97,3,-.7,43,32],[93,3,-.7,43.57,32.5],[87,3,-.7,44,32.75],[82,3,-.7,42,31.1,.83],[75,3,-1,42,31],[59,3,-1,39,29],[51,2,-.75,38.4,28.6],[46,2,-.57,38.7,28.3],[43,2,-.36,38.9,27.6],[39,2,-.4,36.4,25,.69],[35,2,0,35.3,23,.53]],36,Me.wool,.782),m([[81,3,-.73,42,30.62,.679],[79.5,3,-.73,43.8,32.63],[78,3,-.73,44,33.1],[56,2,-.6,41.61,31.34],[54,2,-.63,40.25,30.32,.794]],32,Me.grip,.782);for(let[c,p,s]of[[76.5,44.3,33.4],[58.4,42.36,32.2],[46.4,39.28,29.06]])m([[c+.68,2.85,-.63,p,s],[c-.68,2.85,-.63,p,s]],32,Me.thread,.782);if(m([[92,3,-.63,44.23,32.79],[88.4,3,-.63,44.75,33.17]],32,Me.scotch,.782),m([[79,1,30,16,2,.41],[77,1,31,21,5,.68],[74,1,31,23,5.8],[58,1,30,22.5,6.05],[55,1,29.55,20,5.5],[53.5,1,29.2,17,4,.63]],16,Me.steel,.41),e){for(let c=0;c<3;c++){let p=(c-1)*11+1;n(p,36.38,66,4.12,4.12,1.39,Me.brass,14),n(p,37.75,66,2.93,2.93,1.04,11+c,14)}for(let c of[-1,1])n(1+c*18.38,35.7,66,1.31,1.31,1.22,Me.steel,8)}else{for(let c of[-1,1])n(1+c*17.26,36.22,66,2.481,2.481,1.312,Me.brass,10);m([[79,1,38,9,5],[75,1,38,12,6.3],[53,1,38,13,6.4],[51.7,1,38,12,6.25],[50.3,1,38,12.2,6.43],[49,1,38,11.824,5.95]],24,Me.grip,.693);for(let c of[74,70,66,62,58])m([[c+1,1,38,12.78,6.7],[c,1,38,13,6.8],[c-1,1,38,12.88,6.7]],24,Me.steel,.697);m([[49.23,1,38,10.4,4.7],[48.66,1,38,9.76,4.4]],20,Me.lens,.79)}let f=new ut.BufferGeometry;return f.setAttribute("position",new ut.Float32BufferAttribute(t,3)),f.setAttribute("joint",new ut.Float32BufferAttribute(o,4)),f.setAttribute("finish",new ut.Float32BufferAttribute(a,4)),f.setIndex(l),f.computeVertexNormals(),f.computeBoundingSphere(),f.boundingSphere.radius+=80,La.set(e,f),f}var kn=`
 varying vec3 P,N,Q;
 varying vec4 F;
 uniform vec2 curl;
 uniform float filmWater,space,count,clock,beam,storm,flash;
`,y2=kn+`
 attribute vec4 joint,finish;
 mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
 void flex(inout vec3 p,inout vec3 n,float z,float a){
    float bend=smoothstep(-5.81,5.81,z-position.z);
    mat2 r=rot(a*bend);
    vec2 c=vec2(-1.4,z);
    p.yz=c+r*(p.yz-c);n.yz=r*n.yz;
 }
 void main(){
    vec3 p=position,n=normal;F=finish;Q=position;
    if(joint.x>.5&&joint.x<4.5){
       float press=joint.x<1.5?curl.y:curl.x;
       float slack=.09+.045*joint.x;
       flex(p,n,joint.y-joint.z-joint.w,.118+.677*press);
       flex(p,n,joint.y-joint.z,slack+.983*press);
       flex(p,n,joint.y,slack+.904*press);
    }else if(joint.x>4.5){
       float t=smoothstep(25.,79.,27.-position.z);
       float a=t*(.173*curl.y+.367*curl.x);
       p.xy=rot(-a*.57)*(p.xy-vec2(-33.,-8.))+vec2(-33.,-8.);
       n.xy=rot(-a*.57)*n.xy;
       p.xz=rot(-a)*(p.xz-vec2(-37.,16.))+vec2(-37.,16.);
       n.xz=rot(-a)*n.xz;
    }
    P=(modelMatrix*vec4(p,1.)).xyz;N=normalize(mat3(modelMatrix)*n);
    gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`,Q2=kn+et+`
 uniform sampler2D mist;
 uniform vec2 circuit;
 float sat(float a){return clamp(a,0.,1.);}
 void main(){
    vec3 V=normalize(cameraPosition-P);
    vec3 n=normalize(N);if(dot(n,V)<0.)n=-n;
    float k=F.x,ao=F.y;
    vec2 q=vec2(Q.x-.872*Q.y,Q.z+.603*Q.y);
    vec3 grain=texture2D(mist,q*.0364).rgb,ingrain=texture2D(mist,q*.009).rgb;
    vec3 hi=texture2D(mist,q*.222).rgb;
    vec2 l=q*vec2(4.47,3.54);
    float visible=1.-smoothstep(.512,2.617,max(fwidth(l.x),fwidth(l.y)));
    float warp=sin(l.x*1.31+1.6*sin(l.y*.981))*cos(l.y-1.4*cos(l.x));
    float seam=abs(F.z);
    float back=smoothstep(-.036,.293,F.w);
    float cuff=step(48.,Q.z);
    float cotton=0.,rough=.69,metal=0.;
    vec3 cloth=vec3(.226,.237,.184);
    vec3 hide=vec3(.26,.173,.109);
    vec3 sole=vec3(.083,.081,.069);
    vec3 base=cloth,lit=vec3(0.);
    if(k<.5){
       base=mix(sole*1.62,cloth,back)*(.849+.246*back);
       base*=1.-.25*smoothstep(.771,.986,seam);
       cotton=.87;
    }else if(k<1.5){
       base=hide*mix(1.232,.753,step(.48,seam));
       base*=.861+.357*ingrain.b;
    }else if(k<2.5){
       base=vec3(.099,.082,.063)*(.529+.866*ingrain.r+.28*grain.g);
       rough=.493;
    }else if(k<3.5){
       base=mix(vec3(.084,.071,.054),vec3(.496,.384,.252),smoothstep(.49,.62,fract(q.y*.333+.142)));
       rough=.732;
    }else if(k<4.5){
       rough=.487;
       base=sole*(.93+.19*grain.g);
       if(cuff>.5)cotton=.514;
    }else if(k<5.5){
       metal=.853;rough=.317;
       base=vec3(.391,.252,.121);
    }else if(k<6.5){
       base=vec3(.627,.319,.092);
       cotton=.424;
    }else if(k<7.5){
       float ribs=.5+.5*cos(Q.x*1.91-Q.y*.633);
       base=cloth*(.435+.268*ribs);
       cotton=1.;
    }else if(k<8.5){
       base=mix(vec3(.083,.062,.027),vec3(.497,.376,.231),smoothstep(.23,.339,fract(Q.x*.214+Q.y*.116)));
    }else if(k<9.5){
       metal=.727;rough=.363;
       base=vec3(.14,.162,.154)*(.847+.389*ingrain.g);
    }else if(k<10.5){
       metal=.72;rough=.19;base=vec3(.39,.439,.433);lit=beam*vec3(.929,.886,.759);
    }else{
       rough=.16;base=vec3(.022,.038,.033);
       lit=vec3(.896,.488,.14)*step(k-10.2,count)*(1.17-.457*seam);
    }
    if(Q.z<24.&&Q.z> -27.&&k<2.){
       float wrinkle=Q.z+2.56*sin(.13*Q.x)+.027*Q.x*Q.x;
       float seam=1.-smoothstep(.24,1.64,abs(wrinkle-12.*sign(Q.x)));
       float fold=sin(wrinkle*1.017+.14*grain.g);
       base*=.979-.158*seam+.081*fold;
       float side=sin(Q.x*1.759+.034*Q.z);
       base*=1.+.047*side;
    }
    if(F.w<-.426&&k<5.){
       float hex=sin(q.x*2.61)*sin(q.y*2.58);
       base*=1.-.37*visible*smoothstep(.146,.573,hex);
    }
    float wet=filmWater;
    float wear=smoothstep(.586,.811,.42*grain.g+.226*hi.r+.437*ingrain.r);
    float thread=warp*cotton*visible*.216;
    base*=.68+.279*ingrain.g+.247*grain.g+.134*hi.r+thread;
    base=mix(base,vec3(.535,.398,.223),wear*(.192+.243*metal));
    vec3 fine=(hi-.48)*.14+(grain-.472)*.106;
    n=normalize(n+fine*(1.-.434*metal));
    float key=max(0.,dot(n,solar))*pcfSun(P,n);
    vec3 outSky=mix(vec3(.681,.743,.793),vec3(.128,.164,.191),storm)+flash;
    vec3 outLight=outSky*(.826+.32*n.y)+day*vec3(.781,.655,.49)*key;
    float ward=1.-step(.9,space);
    float room=1.-step(2.88,space);
    vec3 window=mix(vec3(.629,.74,.79),vec3(.393,.652,.681),ward);
    vec3 lamp=normalize(vec3(.047,.724,-.111)+vec3(ward*-.529,.01,.171));
    vec3 reflected=window*(.439+.414*max(.0,dot(n,lamp)))*(.62+.38*day+.367*flash);
    reflected+=vec3(.924,.546,.262)*max(0.,dot(n,normalize(vec3(-.25,.59,.114))))*(.221+.516*circuit.x)*(1.-.72*ward);
    vec3 light=mix(outLight,reflected,room);
    light+=vec3(.287,.27,.247)*beam+vec3(.094,.096,.087)*(.691+.309*day);
    float power=.247+.481*metal+.381*wet;
    vec3 R=reflect(-V,n);
    float shine=pow(sat(dot(R,mix(solar,lamp,room))),mix(91.,14.,rough));
    float edge=pow(1.-sat(dot(V,n)),4.);
    float specular=(.467*shine+.487*edge)*power;
    vec3 c=(base*(1.-.278*wet)*light+specular*mix(outSky,window*.723,room))*ao+lit;
    if(P.z>25.3&&P.z<29.7&&P.x< -11.68&&P.x> -21.58&&P.y< -6.468)c=mix(c,vec3(.02,.083,.088),.39);
    gl_FragColor=vec4(clamp(c,vec3(.008),vec3(1.)),1.);
 }`;function zn(e){let t=e==="left",o={value:new ut.Vector2},a={value:0},l=se({side:ut.DoubleSide,defines:{SIMPLE_PCF:1},uniforms:{...oe,...Ia,curl:o,filmWater:a},vertexShader:y2,fragmentShader:Q2}),r=new ut.Mesh(A2(t),l);return r.name=t?"Fork_Left":"Fork_Right",r.scale.set(t?-.001:.001,.001,.001),r.rotation.order="YXZ",{root:r,pose(i,m,B=!1,n=1/60){o.value.set(i,m),a.value=B?1:Math.max(0,a.value-n*.145)},dispose(){l.dispose()}}}function Pn(e,t,o,a,l,r,i){let[m,B,n,f,c,p,s]=Mn[0],x=-Math.abs(m)*.043,g=B-c;function v(h,A){let b=Oo(A),z=Wo(A),Q=x+1.4,y=g-h;x=-1.4+b*Q+z*y,g=h-z*Q+b*y}v(B-n-f,.118+.677*o),v(B-n,.135+.983*o),v(B,.135+.904*o);let w=Oo(.15)*x-Wo(.15)*g,d=Wo(.15)*x+Oo(.15)*g;return e.set((t==="left"?-1:1)*(m+c*s),w,d).multiplyScalar(.001).applyQuaternion(i.copy(a)).applyQuaternion(l.quaternion).add(r)}import*as mt from"./lib/three.module.min.js";var Ln=new mt.Vector3(0,1,0),Lt=new mt.Vector3,Da=new mt.Vector3,Wt=new mt.Quaternion,Tn=e=>Math.abs(e)>.165?Math.sign(e)*(Math.abs(e)-.165)/.835:0;function C2(e){let t=e?.axes||[],o=t.length>=4?2:0;return[Tn(t[o]||0),Tn(t[o+1]||0)]}function E2(e,t,o){let a=t.clone().sub(e.position);e.rotation.y+=o,e.position.add(a).sub(a.applyAxisAngle(Ln,o))}function In(e,t,o,a){let l=[],r=[],i=new Set,m=e.domElement,B=document.querySelector("#pad"),n=0,f=0,c,p,s=!1,x=null,g=0,v=matchMedia("(pointer:coarse)").matches;v&&document.querySelector("#hud").classList.add("touch");let w=new mt.Vector3,d=new mt.Quaternion;for(let u=0;u<2;u++){let C=e.xr.getControllerGrip(u);t.add(C);let E,P;C.addEventListener("connected",L=>{P=L.data,E&&(C.remove(E.root),E.dispose()),E=zn(P.handedness),C.add(E.root),E.root.rotation.x=.15}),C.addEventListener("disconnected",()=>{P=null,E&&(E.root.visible=!1)}),r.push(L=>{if(E&&P){let k=P.gamepad?.buttons,I=l.some(T=>T.live&&T.source===P&&T.wet);E.pose(k?.[1]?.value||0,k?.[0]?.value||0,I,L)}})}function h(){i.clear(),n=f=0,s=!1,p=c=null,g=0,B.firstElementChild.style.transform=""}function A(){h(),x=null;for(let u of l)u.live=!1,u.wet=!1,u.last=-2}addEventListener("blur",h),addEventListener("keydown",u=>{!a.live()||u.repeat||u.altKey||u.ctrlKey||u.metaKey||(i.add(u.code),u.code==="F3"&&(u.preventDefault(),a.toggleStats()),(u.code==="Escape"||u.code==="KeyM")&&a.home(),(u.code==="KeyE"||u.code==="KeyF"||u.code==="Space")&&(u.preventDefault(),a.use(u.code==="KeyF")))}),addEventListener("keyup",u=>i.delete(u.code)),m.addEventListener("pointerdown",u=>{a.live()&&(p=[u.pointerId,u.clientX,u.clientY],m.setPointerCapture(u.pointerId))}),m.addEventListener("pointermove",u=>{!p||p[0]!==u.pointerId||e.xr.isPresenting||(t.rotation.y-=(u.clientX-p[1])*.004,o.rotation.x=ct(o.rotation.x-(u.clientY-p[2])*.004,-1.42,1.42),p[1]=u.clientX,p[2]=u.clientY)}),m.addEventListener("lostpointercapture",()=>{p=null});function b(u){if(u.pointerId!==c)return;let C=B.getBoundingClientRect(),E=u.clientX-C.left-C.width/2,P=u.clientY-C.top-C.height/2,L=Math.max(35,Math.hypot(E,P));n=E/L,f=P/L,B.firstElementChild.style.transform="translate("+n*33+"px,"+f*33+"px)"}B.onpointerdown=u=>{c=u.pointerId,B.setPointerCapture(c),b(u)},B.onpointermove=b,B.onlostpointercapture=()=>{c=null,n=f=0,B.firstElementChild.style.transform=""};let z=new WeakMap,Q=new WeakMap;function y(u,C,E){for(let T of l)T.live=!1;let P=n+ +i.has("KeyD")-+i.has("KeyA"),L=f+ +i.has("KeyS")-+i.has("KeyW"),k=i.has("ShiftLeft")?4:2.35;if(u&&e.xr.isPresenting){let T=u.getViewerPose(e.xr.getReferenceSpace());if(T){let{position:F,orientation:R}=T.transform;if(Da.copy(F),Wt.copy(R),!x){x=!0,Lt.set(0,0,-1).applyQuaternion(Wt),t.rotation.y-=Math.atan2(-Lt.x,-Lt.z);let U=Da.clone().applyQuaternion(t.quaternion);t.position.x-=U.x,t.position.z-=U.z}w.copy(Da).applyQuaternion(t.quaternion).add(t.position),d.copy(t.quaternion).multiply(Wt)}let S=0,D=!1,M=0;for(let F of u.session.inputSources){if(!F.gamepad)continue;let R=F.gamepad,[U,G]=C2(R),N=R.buttons,q=l[M]??(l[M]={pos:new mt.Vector3,tip:new mt.Vector3,forward:new mt.Vector3,prev:new mt.Vector3,wet:!1,last:-2});M++;let H=F.gripSpace||F.targetRaySpace,j=H?u.getPose(H,e.xr.getReferenceSpace()):null;if(j){q.live=!0,q.side=F.handedness,q.source=F,q.pos.copy(j.transform.position).applyQuaternion(t.quaternion).add(t.position);let _=F.targetRaySpace&&u.getPose(F.targetRaySpace,e.xr.getReferenceSpace())||j;q.forward.set(0,0,-1).applyQuaternion(Wt.copy(_.transform.orientation)).applyQuaternion(t.quaternion),Pn(q.tip,q.side,N[0]?.value||0,j.transform.orientation,t,q.pos,Wt)}F.handedness==="right"?(S=U,D=!!N[5]?.pressed):(P=U,L=G);let K=F.handedness==="left"&&!!N[4]?.pressed;K&&Q.get(F)===!1&&a.toggleStats(),Q.set(F,K);let V=!!(N[0]?.pressed||F.handedness==="right"&&N[4]?.pressed);V&&z.get(F)===!1&&a.use(!1,q),z.set(F,V),N[3]?.pressed&&(k=2.65)}if(D?(g||(g=C||1e-4),C-g>1.15&&(a.home(),g=0)):g&&(C-g<.53&&u.session.visibilityState!=="hidden"&&[...u.session.inputSources].some(F=>F.handedness==="right"&&F.gamepad)&&a.cycleLook?.(),g=0),!s&&Math.abs(S)>.66){let F=-Math.sign(S)*Math.PI/6;E2(t,w,F),d.premultiply(Wt.setFromAxisAngle(Ln,F));for(let R of l)R.live&&(R.forward.applyQuaternion(Wt),R.pos.sub(w).applyQuaternion(Wt).add(w),R.tip.sub(w).applyQuaternion(Wt).add(w));s=!0}else Math.abs(S)<.32&&(s=!1);for(let F of r)F(E);k===2.35&&(k=1.65)}else t.rotation.y+=(+i.has("ArrowLeft")-+i.has("ArrowRight"))*E*1.87,o.rotation.x=ct(o.rotation.x+(+i.has("ArrowUp")-+i.has("ArrowDown"))*E*1.27,-1.42,1.42),o.getWorldPosition(w),o.getWorldQuaternion(d);Lt.set(0,0,-1).applyQuaternion(d),Lt.y=0,Lt.normalize();let I=E*k/Math.max(1,Math.hypot(P,L));return{dx:(-Lt.z*P-Lt.x*L)*I,dz:(Lt.x*P-Lt.z*L)*I}}return{sample:y,head:w,view:d,reset:A,suspend:h,touch:v,wands:l}}import*as ht from"./lib/three.module.min.js";import*as Sa from"./lib/three.module.min.js";var z1=new Map,Jo=new Sa.Vector3;async function M2(e,t){return z1.has(t)||z1.set(t,fetch("res/"+t+".wav?v=5").then(o=>{if(!o.ok)throw Error(t);return o.arrayBuffer()}).then(o=>e.decodeAudioData(o)).catch(o=>{throw z1.delete(t),o})),z1.get(t)}function Fa(e,t){let o=e.x,a=-e.z;return o<-12.26&&o>-23.31&&a>34.81&&a<51.18?.77-.31*$(6.84,12.17,t):o>16.71&&o<27.022&&a>40.88&&a<57.16?.805:o<-13.68&&o>-20.042&&a>112.03&&a<115.98?.62:0}function Dn(e){let t=new Set,o=e.createGain(),a={},l=e.createBuffer(1,e.sampleRate*5,e.sampleRate),r=l.getChannelData(0),i=3497947,m=()=>(i=Math.imul(i,1664525)+1013904223>>>0)/4294967296;for(let M=0;M<r.length;M++)r[M]=m()*2-1;o.gain.value=.72,o.connect(e.destination);let B=e.createDelay(.3),n=e.createBiquadFilter(),f=e.createGain();B.delayTime.value=.084,n.frequency.value=1291,f.gain.value=.113,B.connect(n).connect(f).connect(o);let c=!1,p="",s=-1,x=[[-5.099,27.5,!1,-6.16],[15.2,25.67,!1,-5.62]];function g(M,F,R,U=1,G=.15){let N=e.createGain(),q=e.createBiquadFilter(),H=e.createStereoPanner();N.gain.value=0,q.frequency.value=R,q.type="lowpass",q.Q.value=.46,q.connect(N).connect(H).connect(o),H.connect(B);let j=K=>{if(c)return;let V=e.createBufferSource();V.buffer=K,V.loop=!0,V.playbackRate.value=U,V.connect(q),V.start(0,G*K.duration),t.add(V)};return M?M2(e,M).then(j).catch(()=>{}):j(l),{where:F,gain:N.gain,pan:H.pan,cutoff:q.frequency}}let v=g("Fan",[-19.49,-1.04,-114],644,.52,.71),w=g(null,[24.64,-8.284,-46.17],3202,.557,.932),d=g("Fan",[-14.63,-3.6,28.37],2184,.988),h=g("Fan",[12.87,-4.7,20.684],729,.753,.619),A=g("Abyss",[1.71,-3.83,28.46],482,.74),b=g("Gale",[-19,1,-25.4],2615,.873),z=g(null,[-15.22,-5.78,28.84],5829,1.64,.671),Q=g(null,[19.38,-5.68,16.93],4972,1.067,.217),y=g(null,[18.66,-6.48,25.71],2592,.731,.829),u=g(null,[20.94,-4.46,9.61],2864,1.488,.478),C=g(null,[19.193,-5.612,17.724],361,.882,.631);function E(M){t.add(M),M.onended=()=>{t.delete(M),M.disconnect()}}function P(M,F,R,U,G,N,q=.97,H=0,j=0){if(c||e.state!=="running")return;let K=e.createBufferSource(),V=e.createBiquadFilter(),_=e.createGain(),O=e.currentTime+U;if(K.buffer=l,K.playbackRate.value=q*(.881+m()*.198),V.type=M,V.frequency.value=F,V.Q.value=R,H&&V.frequency.exponentialRampToValueAtTime(H,O+G),_.gain.setValueAtTime(0,O),_.gain.linearRampToValueAtTime(N,O+.011),_.gain.exponentialRampToValueAtTime(3e-5,O+G),K.connect(V).connect(_),j&&e.createStereoPanner){let J=e.createStereoPanner();J.pan.value=j,_.connect(J).connect(o)}else _.connect(o);_.connect(B),K.start(O,m()*2.28),K.stop(O+G+.02),E(K)}function L(M){P("lowpass",667,1.16,0,.186,.394,.91,109),P("bandpass",965,5,.059,.558,.107,1,M?380:1530),P("lowpass",319,2.51,.267,.137,.24)}function k(M=!1){let F=.864+m()*.261,R=p==="river",U=p==="ridge"||p==="road";P("lowpass",329*F,1.521,0,.18,.413,.884,98),M?(P("bandpass",875,1.63,.008,.283,.203,1.392,3249),P("lowpass",4678,.6,.047,.232,.054,1.08,859)):R?(P("bandpass",1650*F,7.2,.008,.152,.127),P("bandpass",684*F,15.8,.047,.318,.268)):(P("highpass",2578,1.089,.014,.161,U?.042:.019),P("bandpass",U?1259:731,1.9,.039,.164,.067)),a.steps=(a.steps||0)+1}let I=new Set;function T(M,F,R){for(let{i:U,release:G}of Ht){if(F<G||I.has(U)||(I.add(U),F>G+.427))continue;let[N,q,,H]=xt[U],j=new Sa.Vector3(q,H,-N).sub(M),K=j.length(),V=.859*Jo.dot(j.normalize()),_=(1-.853*R)/(.943+.00283*K*K),O=Math.min(.353,K/343);P("lowpass",1483,1.35,O,.237,_*.413,.81,136,V),P("bandpass",649,2.74,O+.052,.428,_*.261,1.13,153,V);for(let[J,W]of[[.097,.242],[.27,.118],[.544,.221],[1.064,.296],[1.868,.12],[2.88,.095]])P("highpass",3262,.57,O+J,W,_*.163,1.38,1237,V),P("bandpass",2027,2.18,O+J+.021,W*.719,_*.217,1.64,317,V);a.fault=(a.fault||0)+1}}function S(M,F,R,U,G){let N=Fa(M,U);if(p=N>0?"room":R,c||G-s<.032&&G>=s)return;s=G;let q=e.currentTime;Jo.set(1,0,0).applyQuaternion(F),U>0&&T(M,U,N);function H(ce,ue,le){let[ke,Ce,Fe]=ce.where,Ke=Math.hypot(ke-M.x,Ce-M.y,Fe-M.z)+.08,We=(Jo.x*(ke-M.x)+Jo.y*(Ce-M.y)+Jo.z*(Fe-M.z))/Ke;ce.pan.setTargetAtTime(.841*We,q,.088),ce.gain.setTargetAtTime(ue,q,.162),le&&ce.cutoff.setTargetAtTime(le,q,.195)}let j=1-$(-6.56,-2.437,M.x),K=M.z>3.86&&M.y<1.91,V=K?$(7.3,11.736,M.x)*(1-$(14.13,18.66,M.x)):0,_=K?$(-7.336,-4.061,M.x)*(1-$(9.53,13.79,M.x)):0,O=K?$(13.316,15.791,M.x)+$(-2.74,.3,M.y)*(1-$(7.27,9.11,M.z)):1,J=K?$(13.169,14.483,M.z)*(1-$(17.179,18.578,M.z))*$(14.91,16.04,M.x):0,W=1-.648*$(8.616,11.184,U),Y=K?j:0,X=K?$(11.81,16.36,M.x):1,ee=K?.088*V+.912*X:.826,re=Math.min(1,O)*(1-N*.737),ae=Math.hypot(M.x+19.49,M.z+114);H(v,(.104-.054*$(7,10,U))/(1+.22*ae*ae),441+288*N);let ie=Math.hypot(M.x-24.64,M.z+46.17);H(w,(.012+.07*$(2,9,U))/(1+.051*ie*ie),223+1436*N);let ge=(ce,ue,le,ke)=>ee/(1+((M.x-ce)**2+(M.z-le)**2+(M.y-ue)**2)/ke**2);H(d,Y*.116*W,1356),H(h,(V*.168+_*.029)*W,799+V*677),H(A,.094*Y+.162*_+.044*V),H(b,(.058+.053*$(0,5,U))*re,534+re*2197);let pe=Math.hypot(M.x+15.22,M.z-28.84);H(z,.061*Y/(1+.167*pe),4896);let me=.889+.061*Math.sin(.981*G)+.081*Math.cos(1.517*G);H(Q,ge(19.38,-5.68,16.93,5.69)*.132*me,1246+X*(3556-J*1338)),H(y,ge(18.66,-6.48,25.71,3.54)*.057*me,616+1862*X),H(u,ge(20.94,-4.46,9.61,6.96)*.102*(1.85-me),1225+2233*X),H(C,ge(18.77,-4.91,16.922,7.1)*(.149+.21*J),439),f.gain.setTargetAtTime(.063+.264*_+.22*Y+.237*J+.123*V+.252*N,q,.143);for(let ce of x){let le=Math.hypot(M.x-ce[0],M.z-ce[1],(M.y-ce[3]-1.31)*.37)<(ce[2]?1.856:1.718);le!==ce[2]&&(ce[2]=le,L(le),a.door=(a.door||0)+1)}}function D(){c=!0;for(let M of t)M.stop();t.clear(),B.disconnect(),f.disconnect(),o.disconnect()}return{stop:D,tick:S,step:k,sourceCount:a}}import*as Sn from"./lib/three.module.min.js";var P1;function k2(e,t){let{bytes:o,meta:a}=t,l=t.off,r=a.count.map(i=>{let m=e.createBuffer(1,i,24e3),B=m.getChannelData(0);for(let n=0;n<i;n++)B[n]=o.getInt16(l,!0)/32768,l+=2;return m});if(l!==o.byteLength)throw Error("Audio cue alignment");return{buffers:r,events:a.events}}var T1=new Sn.Vector3;function Fn(e,t){if(!e||!t.motion)return null;let o=e.createGain(),a=e.createDynamicsCompressor(),l=e.createBiquadFilter(),r={events:0,engines:0,resets:0,scheduled:0,aircraft:0};l.frequency.value=16500,l.Q.value=.593,a.threshold.value=-9,a.knee.value=8,a.ratio.value=6,o.gain.value=.516,o.connect(l).connect(a).connect(e.destination);let i=!1,m=!1,B=-1,n=-1,f,c=[],p=[],s=[],x=()=>{p=f.events.map(d=>[...d]),r.scheduled=p.length+2*t.motion.release.length;for(let[d,[h,A,b,z]]of t.motion.release.entries())p.push([d%2?14:7,h-.022,A,b,z,.814,.77+.065*(d%5),10.7],[17,h-.016,A,b,z,.66,1.34,4.1])};P1??(P1=it("foley5").then(d=>k2(e,d)).catch(d=>{P1=null,console.warn("Foley",d.message)})),P1.then(d=>{m||!d||(f=d,i=!0,x())});function g(d,h,A,b,z,Q=!1,y=0,u=-1){let C=e.createBufferSource(),E=e.createGain(),P=e.createStereoPanner();C.buffer=f.buffers[d],C.loop=Q,C.playbackRate.value=z,E.gain.value=0,C.connect(E).connect(P).connect(o),C.start(0,Math.max(0,y%C.buffer.duration));let L={p:h,range:A,level:b,rate:z,gain:E,src:C,pan:P,jet:u,dist:0,done:!1};return c.push(L),Q?r.engines++:r.events++,C.onended=()=>{L.done=!0,C.disconnect(),E.disconnect(),P.disconnect()},L}function v(){for(let d of c)d.done||d.src.stop();c=[],s=[],r.aircraft=0}function w(){m=!0,v(),o.disconnect(),l.disconnect(),a.disconnect()}return{stop:w,stats:r,tick(d,h,A,b,z){if(!i||m||e.state!=="running"||((d<B-.2||h<n-.2)&&(v(),x(),B=n=-1,r.resets++),h<0&&d<=0))return;let Q=h>=0&&h<lo;if(!!r.aircraft===Q&&h-n<.024&&d-B<.024)return;let y=Math.max(.001,h-n);B=d,n=h;let u=e.currentTime,C=z==="ward"?1:z==="passage"?.953:z==="pump"?.724:Fa(A,d);if(l.frequency.setTargetAtTime(338+15480*(1-C)**2,u,.284),o.gain.setTargetAtTime(.516*(1-.948*C),u,.344),Q&&!r.aircraft){for(let P=0;P<7;P++)g(0,[0,0,0],P?82:44,P?.255:.702,.94+.01*P,!0,h+.94*P,P);g(1,[0,0,0],41,.398,1,!0,h+.51,0),r.aircraft=8}s.length||(s.push(g(2,[-12,5,-49],45,.23,.95,!0)),s.push(g(3,[4,2,-70],75,.29,.839,!0,.28)),s.push(g(4,[-31,14,-44],126,.068,.891,!0,1.36)));let E=$(.26,8.3,d);s[0].level=.068+.591*E,s[1].level=.093+.428*E,s[2].level=.029+.53*E,T1.set(1,0,0).applyQuaternion(b);for(let P=p.length-1;P>=0&&d>0;P--){let[L,k,I,T,S,D,M,F]=p[P];if(d<k)continue;let R=Math.hypot(I-A.x,T-A.y,S-A.z),U=(d-k-R/343)*M;U<0||(U<f.buffers[L].duration&&g(L,[I,T,S],F,.817*D,M,!1,U),p.splice(P,1))}for(let P=c.length-1;P>=0;P--){let L=c[P];if(L.done){c.splice(P,1);continue}if(L.jet>=0&&!Q){L.src.stop(),L.done=!0,r.aircraft--;continue}let k=L.jet>=0?t.motion.planes[L.jet]:L.p,I=k[0]-A.x,T=k[1]-A.y,S=k[2]-A.z,D=Math.hypot(I,T,S)+.001,M=L.level/Math.sqrt(1+(D/L.range)**2);if(L.jet>=0){let F=L.dist>0?(D-L.dist)/y:0;L.dist=D;let R=Math.min(1.79,Math.max(.61,343/(343+Math.max(-171,F))));L.src.playbackRate.setTargetAtTime(R*L.rate,u,.079),M*=aa(L.jet,h)*(1-$(427,1050,D))}L.gain.gain.setTargetAtTime(M,u,.018),L.pan.pan.setTargetAtTime(.918*(T1.x*I+T1.y*T+T1.z*S)/D,u,.025)}}}}import*as fe from"./lib/three.module.min.js";var{sin:z2,cos:P2}=Math,Nn=fe.Vector3,Ra=Math.PI*2;function T2(){let e=document.createElement("canvas");e.width=1024,e.height=320;let t=e.getContext("2d"),o=t.createRadialGradient(529,63,30,475,154,612);o.addColorStop(0,"#fff0bd"),o.addColorStop(.47,"#eac98b"),o.addColorStop(.83,"#9b703c"),o.addColorStop(1,"#4d2918"),t.fillStyle=o,t.fillRect(0,0,1024,320),t.fillStyle="#301d11",t.textAlign="center",t.font="bold 29px Consolas, monospace",t.fillText("H O Y O    /    L O N G   W A V E",512,48);for(let l=0;l<81;l++){let r=55+11.4*l,i=169+Math.pow((l-40)*.116,2);t.fillRect(r,i,l%10===0?4.5:2,l%10===0?48:l%5===0?33:18),l%10||(t.font="bold 43px Consolas, monospace",t.fillText(String(72+l/2),r,i-18))}t.fillRect(55,231,915,3),t.fillRect(55,74,915,2),t.font="bold 25px Consolas, monospace",t.fillText("RECEIVER   No. 0137      \u2022      SIGNAL / MHz",513,284);for(let l=0;l<4600;l++)t.fillStyle="rgba(60,26,4,"+Math.random()*.31+")",t.fillRect(Math.random()*1024,Math.random()*320,Math.random()*3,Math.random()*2);let a=new fe.CanvasTexture(e);return a.anisotropy=8,a}var L2=`
 attribute float finish;
 varying float paint;
 varying vec2 tex;
 varying vec3 wp,localP,n;
 void main(){
   wp=(modelMatrix*vec4(position,1.)).xyz;
   localP=position;tex=uv;paint=finish;
   n=normalize(mat3(modelMatrix)*normal);
   gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
 }`,I2=`
 varying float paint;
 varying vec2 tex;
 varying vec3 wp,localP,n;
 uniform float clock,amplitude,storm,beam,day,flash,indoor,received;
 uniform vec3 solar,lamp,dir,red,socket;
 uniform sampler2D mist,dialTexture;
 float sat(float v){return clamp(v,0.,1.);}
 void main(){
   vec3 V=normalize(cameraPosition-wp);
   vec3 N=normalize(n);
   vec3 mirror=reflect(-V,N);
   float facing=abs(dot(V,N)),fr=pow(1.-facing,3.);
   vec3 p=localP;
   vec2 q=vec2(p.x+.53*p.z,p.y+p.z*.81);
   vec3 rust=texture2D(mist,q*1.83).rgb;
   vec3 oxide=texture2D(mist,q*7.24).rgb;
   float scratch=texture2D(mist,q*vec2(3.41,19.04)).g;
   float crust=smoothstep(.577,.696,.54*rust.r+.346*oxide.g+.16*scratch);
   vec3 source=socket;
   float r=length(source-wp);
   float spill=amplitude*exp(-r*5.84)*(.35+1.21*max(.0,dot(N,normalize(source-wp))));
   vec3 lightV=normalize(vec3(-.28,.74,.48));
   float lit=mix(day*max(.0,dot(solar,N)),.41*max(.0,dot(N,lightV)),indoor);
   float torch=beam*smoothstep(.78,.968,dot(normalize(wp-lamp),dir))/(.78+.119*dot(wp-lamp,wp-lamp));
   vec3 ambient=mix(vec3(.424,.49,.56),vec3(.238,.388,.375),indoor)*(.872+.362*N.y);
   vec3 L=ambient*(1.-.793*storm)+vec3(1.,.933,.792)*(lit+.97*torch)+flash*.78;
   float rough=.67;
   vec3 base=vec3(.135,.234,.223);
   if(paint>.5){base=vec3(.062,.069,.067);rough=.75;}
   if(paint>1.5){base=vec3(.354,.379,.371);rough=.33;}
   if(paint>2.5){base=vec3(.529,.377,.198);rough=.38;}
   if(paint>3.5){base=vec3(.141,.126,.111);rough=.456;}
   if(paint>4.5){base=vec3(.034,.036,.037);rough=.924;}
   float rim=pow(sat(dot(mirror,mix(solar,lightV,indoor))),18.+125.*(1.-rough));
   float silver=mix(.035,.32,sat(mirror.y*1.75+.145))*(1.-storm*.863);
   base*=.584+.54*oxide.r+.43*scratch;
   if(paint<4.5)base=mix(base,vec3(.311,.158,.076)*(.52+.87*oxide.b),crust*.88);
   vec3 c=base*L+vec3(.925,.954,.926)*(silver*(.24+fr)+rim*.58)*(1.-rough*.83);
   c+=vec3(.982,.133,.041)*spill*(.27+.89*fr);
   if(paint>5.5){
      vec3 face=texture2D(dialTexture,tex).rgb;
      float pointer=abs(tex.x-(.672-.338*received+.012*sin(clock*3.38)));
      c=mix(face*vec3(.857,.769,.61)*(.942+.038*amplitude),vec3(.431,.019,.004),1.-smoothstep(.004,.009,pointer));
      c+=.064*fr;
   }
   if(paint>6.5){
     // Fluted, stepped Fresnel optic. Vertical glints move with the observer.
     float angle=atan(p.x,p.z);
     float h=p.y-1.269;
     float groove=sin(angle*56.);
     float prism=.51+.49*cos(317.*h);
     float hot=exp(-pow(abs(h)*16.,2.))*pow(facing,3.3);
     float arc=.53+.34*prism+.139*groove;
     c=vec3(.367,.012,.011)+amplitude*(vec3(.77,.031,.012)*(.567+.61*arc)+vec3(.99,.458,.109)*hot*(.56+.42*prism));
     c+=vec3(.921,.416,.232)*pow(sat(dot(mirror,normalize(vec3(.51,.52,.64)))),34.)*.479;
     c+=vec3(.51,.243,.184)*fr*(.27+.19*groove);
   }
   float viewRange=length(cameraPosition-wp);
   float fog=1.-exp(-max(0.,viewRange-2.16)*(.0031+.017*storm+.009*indoor));
   c=mix(c,mix(vec3(.418,.472,.474),vec3(.096,.126,.148),storm),fog*(paint>6.5?.51:.89));
   gl_FragColor=vec4(c,1.);
 }`;function Rn(e){let t=[],o=[],a=[],l=[],r=[],i=(v,w,d=0,h=0,A=0)=>{let{position:b,uv:z,normal:Q}=v.attributes,y=t.length/3;for(let u=0;u<b.count;u++)t.push(d+b.getX(u),h+b.getY(u),A+b.getZ(u)),a.push(Q.getX(u),Q.getY(u),Q.getZ(u)),o.push(z?.getX(u)||0,z?.getY(u)||0),l.push(w);if(v.index)for(let u of v.index.array)r.push(y+u);else for(let u=0;u<b.count;u++)r.push(y+u);v.dispose()},m=(v,w,d,h,A,b,z,Q)=>{let y=new fe.Shape,u=h/2-z,C=A/2-z;y.moveTo(-u,-A/2),y.lineTo(u,-A/2),y.quadraticCurveTo(h/2,-A/2,h/2,-C),y.lineTo(h/2,C),y.quadraticCurveTo(h/2,A/2,u,A/2),y.lineTo(-u,A/2),y.quadraticCurveTo(-h/2,A/2,-h/2,C),y.lineTo(-h/2,-C),y.quadraticCurveTo(-h/2,-A/2,-u,-A/2);let E=Math.min(.0039,b*.18);i(new fe.ExtrudeGeometry(y,{depth:e?b:b-2*E,curveSegments:e?2:4,bevelEnabled:!e,bevelSize:E,bevelThickness:E,bevelSegments:2}).translate(0,0,-b*.5+(e?0:E)),Q,v,w,d)},B=(v,w,d,h,A,b,z=!1,Q=24)=>{let y=new fe.CylinderGeometry(h,h,A,e?Math.max(5,Math.round(Q*.32)):Q);z&&y.rotateX(Math.PI*.5),i(y,b,v,w,d)},n=(v,w,d,h,A,b,z=!0)=>i(new fe.TorusGeometry(h,A,e?3:6,e?12:32).rotateX(z?Math.PI*.5:0),b,v,w,d),f=(v,w,d,h=12)=>i(new fe.TubeGeometry(new fe.CatmullRomCurve3(v.map(A=>new Nn(...A))),e?Math.max(2,Math.ceil(h*.39)):h,w,e?4:7,!1),d),c=(v,w,d,h,A,b,z)=>i(new fe.BoxGeometry(h,A,b),z,v,w,d),p=(v,w,d=32)=>i(new fe.LatheGeometry(v.map(([h,A])=>new fe.Vector2(h,A)),e?14:d),w),s=[];for(let v=0;v<3;v++){let w=Math.PI+Ra*v/3,d=Math.sin(w),h=Math.cos(w);s.push([d*.329,h*.329]),f([[d*.329,.027,h*.329],[d*.223,.315,h*.223],[d*.079,.709,h*.079]],.019,4,5),f([[d*.21,.347,h*.21],[d*.13,.397,h*.13],[0,.49,0]],.009,2,3),f([[d*.216,.335,h*.216],[d*.202,.377,h*.202]],.024,3,3),B(d*.329,.017,h*.329,.04,.034,1),B(d*.329,.037,h*.329,.03,.012,2)}if(B(0,.541,0,.032,.419,2),B(0,.477,0,.051,.057,1),B(0,.696,0,.107,.064,4),B(0,.742,0,.135,.036,2),n(0,.751,0,.139,.007,3),m(0,.929,0,.438,.341,.249,.039,0),m(0,.931,.123,.412,.319,.019,.032,1),m(0,.931,.131,.396,.303,.02,.027,0),m(0,.931,-.125,.39,.29,.019,.027,4),!e)for(let v=-6;v<=6;v++)c(0,.931+v*.015,-.137,.277,.008,.005,1),c(0,.935+v*.015,-.142,.282,.003,.009,2);for(let v of[-1,1])if(f([[v*.189,.79,.029],[v*.236,.81,.029],[v*.239,.901,.029],[v*.239,1.063,.029],[v*.194,1.077,.029]],.012,3),!e)for(let w of[.803,1.056])B(.175*v,w,.145,.0096,.008,3,!0,8),B(.172*v,w,-.139,.0075,.006,2,!0,7),c(.175*v,w,.15,.01,.002,.002,1);m(-.095,.945,.143,.134,.218,.012,.013,5);for(let v=-7;v<=7;v+=e?3:1)c(-.095,.945+v*.0132,.157,.118,.005,.012,0),c(-.095,.947+v*.0132,.164,.118,.0012,.002,2);for(let v of[-1,1])c(-.095+v*.045,.945,.158,.004,.195,.006,4);m(.074,1.008,.147,.187,.079,.018,.012,3),m(.074,1.008,.157,.171,.065,.008,.005,1),i(new fe.PlaneGeometry(.158,.052),6,.074,1.008,.1613);for(let v=0;v<2;v++){let w=.028+v*.091,d=.9;if(B(w,d,.153,.042,.021,3,!0),B(w,d,.174,.033,.046,1,!0),n(w,d,.197,.028,.0027,2,!1),!e)for(let h=0;h<19;h++){let A=Ra*h/19;c(w+.033*P2(A),d+.033*z2(A),.177,.0033,.0032,.03,4)}c(w,d+.012,.198,.003,.024,.002,3)}for(let v=0;v<3;v++){let w=.018+.054*v;B(w,.821,.15,.012,.024,1,!0,8),f([[w,.821,.154],[w,.832+(v===0?-.027:0),.181]],.005,2,3)}f([[.185,.968,-.117],[.278,.927,-.183],[.303,.685,-.081],[.277,.436,.092],[.143,.385,.163],[.098,.584,.128],[.134,.754,.06]],.008,1,30),f([[-.183,.839,-.117],[-.24,.851,-.147],[-.276,.692,-.051],[-.126,.478,-.13],[-.064,.725,-.083]],.009,4,22),B(0,1.128,0,.142,.053,4,!1,40),p([[.05,1.14],[.14,1.144],[.14,1.157],[.119,1.161],[.111,1.181],[.002,1.182]],0,40),n(0,1.155,0,.137,.0055,3);let x=[[0,1.163],[.091,1.163],[.103,1.183]];if(!e)for(let v=0;v<10;v++)x.push([.096,1.181+v*.0181],[.101,1.19+v*.0181],[.101,1.194+v*.0181]);if(x.push([.098,1.361],[.091,1.378],[.067,1.393],[0,1.405]),p(x,7,56),!e)for(let v=0;v<8;v++){let w=(v+.5)*Ra/8,d=Math.sin(w),h=Math.cos(w);B(d*.122,1.161,h*.122,.008,.012,2,!1,6),f([[d*.109,1.172,h*.109],[d*.121,1.193,h*.121],[d*.121,1.331,h*.121],[d*.099,1.385,h*.099]],.0039,3,10)}if(!e)for(let v=0;v<3;v++)n(0,1.202+v*.072,0,.121,.0043,3);p([[0,1.375],[.134,1.375],[.145,1.381],[.145,1.39],[.137,1.396],[.118,1.4],[.091,1.426],[.037,1.446],[0,1.448]],0,40),n(0,1.386,0,.144,.004,2),B(0,1.449,0,.039,.015,3),n(0,1.485,0,.034,.006,4,!1);let g=new fe.BufferGeometry;g.setIndex(r);for(let[v,w,d]of[["position",t,3],["normal",a,3],["uv",o,2],["finish",l,1]])g.setAttribute(v,new fe.Float32BufferAttribute(w,d));return{g,feet:s,positions:t}}function Yo(){let e=new fe.Group,t={...oe,socket:{value:new Nn},dialTexture:{value:T2()},indoor:{value:0},amplitude:{value:1},received:{value:0}},o=Rn(!1),a=Rn(!0),{g:l,feet:r}=o,i=new fe.Mesh(l,se({uniforms:t,side:fe.DoubleSide,vertexShader:L2,fragmentShader:I2}));e.add(i);let m=new fe.Mesh(new fe.SphereGeometry(1,22,13),se({transparent:!0,depthWrite:!1,blending:fe.AdditiveBlending,uniforms:t,vertexShader:`
 varying vec3 V,N;
 void main(){
   vec3 p=(modelMatrix*vec4(position,1.)).xyz;
   N=normalize(mat3(modelMatrix)*normal);V=cameraPosition-p;
   gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
 }`,fragmentShader:`
 varying vec3 V,N;
 uniform float amplitude;
 void main(){
   float a=max(0.,dot(normalize(N),normalize(V)));
   float q=max(0.,1.-a*a);
   float glow=.35*exp(-q*19.)+.091*exp(-q*4.7);
   gl_FragColor=vec4(1.,.099,.026,glow*amplitude);
 }`}));m.position.y=1.268,m.renderOrder=5,e.add(m);let B=new fe.Mesh(new fe.PlaneGeometry(1.34,1.34,12,12).rotateX(-Math.PI*.5),se({uniforms:{feet:{value:r.map(c=>new fe.Vector2(...c))}},transparent:!0,depthWrite:!1,polygonOffset:!0,polygonOffsetFactor:-2,vertexShader:"varying vec2 q;void main(){q=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",fragmentShader:`varying vec2 q;uniform vec2 feet[3];void main(){
      float a=.21*exp(-dot(q,q)*12.);
      for(int i=0;i<3;i++){vec2 r=feet[i]-q;a+=.69*exp(-dot(r,r)*291.);}
      gl_FragColor=vec4(.008,.005,.003,a);
    }`}));e.add(B);function n(c,p){t.indoor.value=p===0?1:0,t.received.value=0;let{x:s,y:x,z:g}=e.position,v=e.rotation.y;t.socket.value.set(s,x+1.268,g);let w=(h,A)=>c.altitude(-g+h*Math.sin(v)-A*Math.cos(v),s+h*Math.cos(v)+A*Math.sin(v))-x,d=B.geometry.attributes.position;for(let h=0;h<d.count;h++)d.setY(h,.007+w(d.getX(h),d.getZ(h)));d.needsUpdate=!0;for(let{g:h,positions:A}of[o,a]){let b=h.attributes.position;for(let z=0;z<b.count;z++){let Q=A[3*z+1];Q>.712||b.setY(z,Q+w(b.getX(z),b.getZ(z))*Math.min(1,(.71-Q)*2.39))}b.needsUpdate=!0,h.computeBoundingSphere()}}function f(c,p,s){p>14.2?i.geometry=a.g:p<12.1&&(i.geometry=o.g),m.scale.setScalar(.477+Math.min(1.4,p*.033)),t.amplitude.value=(s?.49:1)*Math.exp(-Math.max(0,p-10)*(.0074+.0163*oe.storm.value))*(.863+.135*Math.sin(c*5.61)+.048*Math.cos(c*14.81)),t.received.value+=(Number(s)-t.received.value)*.18}return{root:e,place:n,update:f}}function Gn(){let e=document.createElement("canvas");e.width=1024,e.height=144;let t=e.getContext("2d"),o=new ht.CanvasTexture(e);o.colorSpace=ht.SRGBColorSpace;let a=new ht.Mesh(new ht.PlaneGeometry(1.74,.245),new ht.MeshBasicMaterial({map:o,transparent:!0,depthTest:!1,depthWrite:!1,side:ht.DoubleSide}));a.renderOrder=100,a.visible=!1;let l;return{plane:a,show(r){if(l===r)return;l=r,a.visible=!!r,t.clearRect(0,0,e.width,e.height),t.font='42px "Microsoft YaHei",sans-serif',t.textAlign="center";let i=Math.min(1020,t.measureText(r).width+76);t.fillStyle="rgba(3,9,9,.74)",t.fillRect(512-i/2,22,i,100),t.fillStyle="#f6f2e9",t.fillText(r,512,88,975),o.needsUpdate=!0}}}var It,_o,Mo;function Un(e,t,o,a,l,r){!It||!o.motion||(Mo??(Mo=Dn(It)),Mo.tick(a,l,r,e,oe.clock.value),_o??(_o=Fn(It,o)),Number.isFinite(t)&&_o?.tick(e,t,a,l,r))}function Na(){_o?.stop(),_o=null,Mo?.stop(),Mo=null}function Ga(e){if(It)try{e?It.suspend().catch(()=>{}):It.resume().catch(()=>{})}catch{}}function qn(){try{It??(It=new AudioContext),It.state!=="running"&&It.resume().catch(()=>{})}catch{}}function Xo(e){Mo?.step(e)}var Se=e=>document.getElementById(e),Hn=Se("menu"),ro=Se("world"),Ua=Se("hud"),N1=Se("loading"),Vn=Se("caption"),D2=[{target:15.34,offset:.31},{target:31,offset:2.194},{target:70,offset:-1.14}],rt=new qe.Scene,De=new qe.PerspectiveCamera(69,innerWidth/innerHeight,.025,1200),Ne=new qe.Group;Ne.add(De);rt.add(Ne,new qe.HemisphereLight(14151145,5591113,1.85));var Kn=new qe.DirectionalLight(16769990,1.9);Kn.position.set(4,7,1);rt.add(Kn);var ft=[Yo(),Yo(),Yo()],yt=Gn(),G1=ft[0],vt,Dt,Ye,St="",jn=new qe.Vector3,I1=(e,t)=>An(B1(t),w1(e)),D1=(e,t,o)=>ma(-t-Uo,e-Go,Qe,o),On=Mt-.313;rt.add(...ft.map(e=>e.root),yt.plane);var ne,Te,we,Yt=-1,Ft=0,Bt=!1,qa=!1,U1=0,Qe=0,Jt=0,Zo=0,Wn="",Wa=0,n1=!1,q1=!1,Ha="",H1=1/0,i1=1/0,Va=1/0,$o=0,Ka=!1,ja=0,ao=new qe.Vector3,S1=!1,ko=new qe.Vector3,S2=new qe.Vector3,Jn=navigator.userAgent,Yn=/PICO|Oculus|Quest|Wolvic|Vive|XRBrowser|Headset/i.test(Jn),F2=matchMedia("(pointer:coarse)").matches,Nt=F2||Yn||/Android|Mobile/i.test(Jn),_t=new URLSearchParams(location.search),o1,dt=ar({live:()=>Bt,immersive:()=>!!ne?.xr.isPresenting,query:_t,onPause(e){Te?.suspend(),Jt=0,Rt=0,lt=0,Ga(e)}}),a1=0,zo=0,Po=0,K1=Nt&&!_t.has("native")&&!_t.has("fixed")||_t.has("balanced"),_n=K1?.47:.28,F1=1,To=0,e1=0;function R2(e,t){if(!K1||!t||t.session.visibilityState!=="visible"||_t.has("fixed"))return;let o=t.session.frameRate||72;if(To=e<o*.74?To+1:0,e1=e>o*.965?e1+1:0,To<3&&e1<7)return;let a=ct(F1+(To>=3?-.08:.04),.76,1);if(To=e1=0,!(Math.abs(a-F1)<.001))try{let l=t.getViewerPose(ne.xr.getReferenceSpace())?.views;if(!l?.length||!l.every(r=>typeof r.requestViewportScale=="function"))return;for(let r of l)r.requestViewportScale(a);F1=a}catch{}}function N2(e){let t=ne.xr.getSession();if(!Nt||!t||_t.has("fixed")||ne.xr.getFoveation()==null||t.visibilityState==="hidden")return;let o=t.frameRate||72;e<o*.89?(zo++,Po=0):e>o*.975?(Po++,zo=0):zo=Po=0;let a=ct(a1+(zo>=2?.08:Po>=5?-.04:0),_n,.6);if(Math.abs(a1-a)>.001){try{ne.xr.setFoveation(a),a1=a}catch{}Po=zo=0}}var r1=_t.has("stats"),c1="",Rt=0,lt=0;function G2(){r1=!r1,Rt=0,lt=0,Se("perf").hidden=!r1}function U2(e,t,o){if(!Rt||e<Rt){Rt=e,lt=0;return}lt++;let a=e-Rt;if(a<1e3)return;let l=t?ne.xr.getCamera().cameras[0]?.viewport:null,r=t?l?"\u5355\u773C "+Math.round(l.z)+"\xD7"+Math.round(l.w):"\u53CC\u773C":"\u7A97\u53E3 "+ro.width+"\xD7"+ro.height;t&&a<1550&&(N2(lt*1e3/a),R2(lt*1e3/a,o)),c1=Math.round(lt*1e3/a)+" FPS\u3000"+r,Se("perf").textContent=c1,Se("perf").hidden=!r1||t,!t&&K1&&Nt&&a<1450&&Qe-U1>2&&q2(lt*1e3/a),!t&&!Nt&&R1>21e5&&ro.width*ro.height>22e5&&(L1=lt*1e3/a<48&&a<1600?L1+1:0,L1>=3&&(R1=R1>37e5?3686400:21e5,L1=0,Lo())),lt=0,Rt=e}function Ja(){!navigator.xr||ne?.xr.isPresenting||navigator.xr.isSessionSupported("immersive-vr").then(e=>{qa=e,Bt&&!ne.xr.isPresenting&&e&&(Se("vr").hidden=!1)}).catch(()=>{})}Ja();addEventListener("focus",Ja);function Oa(){let e=ne?.xr.isPresenting?ne.xr.getSession()?.visibilityState==="hidden":document.hidden;e&&Te?.suspend(),Bt&&Ga(e||dt.frozen),Jt=Rt=lt=0}document.addEventListener("visibilitychange",()=>{Oa(),document.hidden||Ja()});var s1=1,uo=0,t1=0;function q2(e){if(uo<0){uo++;return}uo=e<36?uo+1:0,t1=e>52?t1+1:0;let t=ct(s1+(uo>=2?e<26?-.15:-.08:t1>=5?.05:0),.7,1);Math.abs(s1-t)>.001&&(s1=t,uo=-2,t1=0,Lo())}var R1=Nt?21e5:8294400,L1=0,j1=0;function Xn(e){j1=e;let t=(81.17-6.17*e)*Math.PI/180;De.fov=2*Math.atan(Math.tan(t/2)/Math.max(1.12,De.aspect))*180/Math.PI,De.updateProjectionMatrix()}function Lo(){!ne||ne.xr.isPresenting||(De.aspect=innerWidth/innerHeight,Xn(j1),ne.setPixelRatio(Math.min(devicePixelRatio,Nt?1.4:2.5,Math.sqrt(R1/innerWidth/innerHeight))*s1),ne.setSize(innerWidth,innerHeight,!1))}function H2(){ne||(ne=new qe.WebGLRenderer({canvas:ro,alpha:!1,antialias:!0,powerPreference:"high-performance"}),ne.xr.enabled=!0,ne.xr.setReferenceSpaceType("local-floor"),ne.xr.setFramebufferScaleFactor(K1?.88:1),o1=or(ne,yt.plane),Te=In(ne,Ne,De,{live:()=>Bt&&!dt.frozen,home:V1,use:$n,toggleStats:G2,cycleLook:dt.next}),addEventListener("resize",Lo),Lo(),ne.xr.addEventListener("sessionend",()=>{q1=!1,Lo(),Yt>=0&&V1()}))}function Ya(e,t=4){Wn=e,Wa=Qe+t}function Zn(e,t,o){try{e?.source?.gamepad?.hapticActuators?.[0]?.pulse(t,o)?.catch(()=>{})}catch{}}function $n(e=!1,t){if(!(!Bt||dt.frozen)){if(!e&&St==="ward"){let o=t?.live?t.pos:Te.head,a=t?.live?t.forward:ko,l=(On-o.y)/a.y,r=o.x+a.x*l,i=o.z+a.z*l;if(l>=0&&l<2.4&&I1(-i,r)){D1(r,i,1.17),Zn(t,.19,45),Xo(!0);return}}oe.beam.value=1-oe.beam.value,Ya(oe.beam.value?"\u624B\u7535\u5DF2\u5F00\u542F":"\u624B\u7535\u5DF2\u5173\u95ED",1.25)}}function V1(){if(Yt<0)return;dt.reset(),o1?.release(),Ft++,Bt=!1,Yt=-1,Na();let e=ne?.xr.getSession();e&&e.end().catch(()=>{}),ne?.setAnimationLoop(null),Te?.reset(),Ua.hidden=ro.hidden=N1.hidden=!0,Hn.hidden=!1,we&&rt.remove(we.group,Dt.group,vt.group),we=null;for(let t of ft)t.root.visible=!1;yt.show("")}async function ei(e,t){dt.reset(),q1=!0;let o;try{if(o=await e,Ft!==t){await o.end();return}if(De.position.set(0,0,0),De.rotation.set(0,0,0),Te.reset(),await ne.xr.setSession(o),o.addEventListener("visibilitychange",Oa),o.addEventListener("end",()=>o.removeEventListener("visibilitychange",Oa),{once:!0}),Ft!==t){o.end().catch(()=>{});return}if(a1=_n,zo=Po=To=e1=0,F1=1,ne.xr.getFoveation()!=null)try{ne.xr.setFoveation(a1)}catch{}Se("vr").hidden=!0,n1=!1}catch{o&&o.end().catch(()=>{}),n1=!0,De.position.set(0,Yt===0?1.35:1.65,0),Se("vr").hidden=!1}finally{q1=!1}}function ti(){return navigator.xr.requestSession("immersive-vr",{requiredFeatures:["local-floor"],optionalFeatures:["bounded-floor"]})}async function V2(e=!1){let t=++Ft;St="",Yt=0,Bt=!1,Zo=0,Wa=0,s1=1,uo=t1=0,Rt=0,lt=0,c1="",Se("perf").hidden=!0,Jt=0,n1=!1,U1=Qe,Ha="",Se("error").textContent="",Se("loadtext").textContent="\u6B63\u5728\u8FDB\u5165\u6C34\u7597\u5BA4",dt.reset(),dt.defaults(),N1.hidden=!1,Hn.hidden=!0,ro.hidden=!1,Ua.hidden=!0,Vn.textContent="";try{j1=0,H2(),Lo(),qn(),Na(),Te.reset(),we&&rt.remove(we.group,Dt.group,vt.group),we=null;for(let n of ft)n.root.visible=!1;sa(0,0,0,Ne.position),Ne.rotation.y=Math.PI*.5,De.position.set(0,ne.xr.isPresenting?0:1.35,0),De.rotation.set(0,0,0),De.quaternion.identity();let o=e&&navigator.xr&&(Yn||qa||_t.has("vr"))&&!ne.xr.isPresenting?ei(ti(),t):Promise.resolve();ne.xr.isPresenting||ne.setAnimationLoop(J2),S1=!1,co();let a=za(1),l=za(0),[r,i,m]=await Promise.all([a,l,Qn(a),o]);if(t!==Ft)return;if(we=r,vt=i,Dt=m,Ye=_r(vt,we,ft),Ye.begin(0),vt.group.position.set(Go,Mt,-Uo),vt.group.rotation.y=Math.PI*.5,rt.add(we.group,vt.group,Dt.group),Er(rt),!Dt.linked){for(let n of Dt.culled)we.sun.add(n,!0);Dt.linked=!0}we.setStage(0,ft.slice(1)),ss(),is(),Ka=!1,ja=0,oe.storm.value=0,oe.flash.value=0,oe.beam.value=0,rt.background=new qe.Color(1055260),Ne.position.y=Ye.altitude(-Ne.position.z,Ne.position.x),ne.xr.isPresenting||(De.rotation.x=-.010472);for(let n=0;n<ft.length;n++){let f=ft[n],c=D2[n],p=c.offset+(n?we.center(c.target):0);n===0?sa(c.target,p,0,f.root.position):f.root.position.set(p,we.altitude(c.target,p),-c.target),f.root.rotation.y=[Math.PI*.5-.023,-.32,Math.PI-.21][n],f.root.visible=n===0,f.place(n===0?{altitude:Ye.lowerFloor}:we,n)}G1=ft[0],oe.red.value.copy(G1.root.position),oe.red.value.y+=1.268,Se("vr").hidden=!navigator.xr||ne.xr.isPresenting||!Nt&&!qa,Se("action").firstElementChild.textContent="\u624B\u7535",S1=!0,we.group.visible=vt.group.visible=Dt.group.visible=!1;for(let n of ft)n.root.visible=!1;co("\u51C6\u5907\u5C71\u8DEF\u548C\u8349\u4E1B");let B=-6.05;if(await we.verge.prime(B,()=>t===Ft),t!==Ft||(we.verge.update({x:0,y:1.65,z:-B},0),await Fr(ne,rt,De,Ae,()=>t===Ft,we.sun,Ne.position),t!==Ft))return;we.group.visible=!1,vt.group.visible=Dt.group.visible=!0,S1=!1,yt.show(""),Jt=0,N1.hidden=!0,Ua.hidden=!1,Bt=!0,U1=Qe,H1=i1=Va=1/0,$o=0,ao.copy(Ne.position),n1&&Ya("VR \u672A\u8FDE\u63A5\uFF0C\u53EF\u70B9\u51FB\u53F3\u4E0A\u89D2\u91CD\u8BD5",4.8)}catch(o){console.error(o),V1(),Se("error").textContent="\u52A0\u8F7D\u5931\u8D25\uFF0C\u8BF7\u7528\u652F\u6301 WebGL 2 \u7684\u65B0\u7248\u6D4F\u89C8\u5668\u91CD\u8BD5\u3002"}}function K2(e){let t=we.center(e),o=we.altitude(e,t),a=5;for(let l=0;l<101;l++){let r=we.center(e+.05),i=we.altitude(e+.05,r),m=Math.hypot(.05,r-t,i-o);if(m>=a)return e+.05*a/m;e+=.05,t=r,o=i,a-=m}return e}function j2(e,t){H1!==1/0||Ye.lowerworld()||(i1===1/0&&(i1=Qe,Va=K2(e)),e>=Va&&Math.abs(t-we.center(e))<=3.15&&(H1=Qe,we.sun.reset()))}function O2(e,t,o){let a=Te.head,l=Ne.position.y,r=a.x,i=a.z;ne.xr.isPresenting&&(e+=r-ao.x,t+=i-ao.z,a.x=ao.x,a.z=ao.z);let m=Math.max(1,Math.ceil(Math.hypot(e,t)/.059)),B=e/m,n=t/m;if(e||t)for(let s=0;s<m;s++)B&&!Ye.blocked(-a.z,a.x+B,a.x,-a.z)&&(a.x+=B),n&&!Ye.blocked(-a.z-n,a.x,a.x,-a.z)&&(a.z+=n),Ye.follow(-a.z,a.x),j2(-a.z,a.x);Ne.position.x+=a.x-r,Ne.position.z+=a.z-i;let f=Ye.altitude(-a.z,a.x);if(Ye.lowerworld()&&I1(-a.z,a.x)&&(f=Math.max(f,Mt-.163-Math.max(.15,a.y-l))),Number.isFinite(f)){let s=ct(f-l,-o*1.95,o*1.95);Ne.position.y+=s,a.y+=s}if(ne.xr.isPresenting){let s=jn.set(a.x-r,Ne.position.y-l,a.z-i);for(let x of Te.wands)x.live&&(x.pos.add(s),x.tip.add(s))}let c=Ye.lowerworld()&&I1(-a.z,a.x),p=Math.hypot(a.x-ao.x,a.z-ao.z);if(p<1.5&&(Zo+=p),ao.copy(a),c!==Ka&&(Ye.lowerworld()&&D1(a.x,a.z,1.31),Ka=c,Xo(!0),Zo=0),Zo>(c?.472:.758)&&(Xo(c),c?D1(a.x,a.z,1.04):Ye.lowerworld()||ma(a.x,a.z,Qe,.78),Zo=0),St==="ward")for(let s of Te.wands){if(!s.live)continue;let x=s.tip,g=x.y<=On+.03&&I1(-x.z,x.x);(g!==s.wet||g&&Qe-s.last>.108&&x.distanceToSquared(s.prev)>.0029)&&(D1(x.x,x.z,g===s.wet?.511:1.05),g!==s.wet&&(Zn(s,.153,31),ja<Qe&&(Xo(!0),ja=Qe+.142)),s.last=Qe,s.prev.copy(x)),s.wet=g}}function W2(e){if(yt.show(e),!e)return;let t=yt.plane;t.quaternion.copy(Te.view),t.position.set(0,-.48,-1.95).applyQuaternion(Te.view).add(Te.head)}function J2(e,t){if(ne.xr.isPresenting?ne.xr.getSession()?.visibilityState==="hidden":document.hidden){Jt=Rt=lt=0;return}if(dt.frozen&&Bt&&!ne.xr.isPresenting){Jt=0,o1.draw(rt,De,Qe,dt.index,!0),dt.save(ro);return}let o=Jt?ct((e-Jt)/1e3,0,.08):0;if(Jt=e,Qe+=o,!Bt){if(!S1&&!N1.hidden&&co(),ne.xr.isPresenting&&Yt!==-1){yt.show(Rr()||"\u6B63\u5728\u52A0\u8F7D\u2026");let v=t?.getViewerPose(ne.xr.getReferenceSpace());if(v){let w=yt.plane,d=v.transform;w.quaternion.copy(d.orientation).premultiply(Ne.quaternion),w.position.set(0,-.128,-2).applyQuaternion(w.quaternion).add(jn.copy(d.position).applyQuaternion(Ne.quaternion)).add(Ne.position)}ne.render(rt,De)}return}if(!ne.xr.isPresenting&&Ye.lowerworld()){let v=Math.max(ct((Ne.position.x+4.11)/11.57,0,1),ct((-Ne.position.z+22.6)/5.8,0,1)),w=v*v*(3-2*v);De.position.y=1.35+.3*w,w!==j1&&Xn(w)}let{dx:a,dz:l}=Te.sample(t,Qe,o);if(!Bt)return;O2(a,l,o);let r=Qe-U1,i=Te.head;ko.set(0,0,-1).applyQuaternion(Te.view);let m=Te.wands.find(v=>v.live&&v.side==="right");kr(oe,m,i,Te.view,ko),oe.clock.value=Qe;let B=-i.z,n=Ye.area(B,i.x),f=Ye.lowerworld();St=n,Ia.space.value=n==="ward"?0:n==="passage"||n==="pump"?1:!f&&B>35.2&&B<50.6&&i.x<-12.59&&i.x>-23?2:3,$o=Math.max(0,Qe-H1);let c=i1===1/0?-1:Qe-i1,p=!f||St==="river"||St==="stairs"||St==="pump"&&i.x>10.41;vt.group.visible=St==="ward"||St==="passage"&&i.x<4.93,we.group.visible=p,we.tick(ne,i,$o,r,c,p,n,ko,Te.view,De),Dt.update(i,n,$o,o),Un($o,c,we,i,Te.view,n);for(let v=0;v<ft.length;v++){let w=ft[v];w.root.visible=v===0?vt.group.visible:p,w.update(Qe,w.root.position.distanceTo(i),!1)}Yt=f?0:B>51?2:1,G1=ft[Yt],oe.red.value.copy(G1.root.position),oe.red.value.y+=1.268;let s=oe.red.value.distanceTo(i);o1.track(n,i,ko,s,S2.copy(oe.red.value).sub(i).dot(ko)/Math.max(.01,s),o);let x=ne.xr.isPresenting;U2(e,x,t);let g=Qe<Wa?Wn:"";x?W2(dt.notice()||(r1&&c1?c1:g)):(yt.show(""),Ha!==g&&(Vn.textContent=g,Ha=g)),zr(ne,oe,Qe),St==="ward"?ga(ne,rt,De,vt,0,Nt,Te,Qe,yt.plane):f?oe.reflectionWeight.value=0:ga(ne,rt,De,we,Yt,Nt,Te,Qe,yt.plane),o1.draw(rt,De,Qe,dt.index,!1)}Se("start").onclick=()=>V2(Nt||_t.has("vr"));Se("back").onclick=V1;Se("action").onclick=()=>$n(!1);Se("vr").onclick=async()=>{!Bt||q1||!navigator.xr||(await ei(ti(),Ft),n1&&Ya("\u8BF7\u5141\u8BB8\u6C89\u6D78\u5F0F VR \u6743\u9650\u540E\u91CD\u8BD5"))};
