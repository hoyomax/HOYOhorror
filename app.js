import*as D from"./lib/three.module.min.js";import*as B from"./lib/three.module.min.js";var le={poolView:{value:null},poolProjection:{value:new B.Matrix4},reflectionWeight:{value:0}},_=new B.PerspectiveCamera,ge=new B.Vector3,we=new B.Vector3,et=new B.Vector3,ze=new B.Plane,Z=new B.Vector4,gt=new B.Vector4,no=new B.Vector3(0,1,0),wt=new Set(["Surface","Shallow"]),We;function yt(e,t,o,a,s){if(le.reflectionWeight.value=0,s||e.xr.isPresenting)return;let r=-.314;if(o.getWorldPosition(ge),o.getWorldDirection(we),ge.y<r+.04||we.y>.65)return;We||(We=new B.WebGLRenderTarget(1024,576,{depthBuffer:!0})),we.add(ge),ge.y=2*r-ge.y,we.y=2*r-we.y,et.set(0,1,0).applyQuaternion(o.quaternion),et.y*=-1,_.position.copy(ge),_.up.copy(et),_.lookAt(we),_.updateMatrixWorld(!0),_.projectionMatrix.copy(o.projectionMatrix),le.poolProjection.value.multiplyMatrices(_.projectionMatrix,_.matrixWorldInverse),ze.set(no,-r).applyMatrix4(_.matrixWorldInverse),Z.set(ze.normal.x,ze.normal.y,ze.normal.z,ze.constant);let i=_.projectionMatrix.elements;gt.set((Math.sign(Z.x)+i[8])/i[0],(Math.sign(Z.y)+i[9])/i[5],-1,(1+i[10])/i[14]),Z.multiplyScalar(2/Z.dot(gt)),i[2]=Z.x,i[6]=Z.y,i[10]=Z.z+1,i[14]=Z.w,_.projectionMatrixInverse.copy(_.projectionMatrix).invert();let n=e.getRenderTarget();for(let c of a.group.children)wt.has(c.name)&&(c.visible=!1);le.poolView.value=null,e.setRenderTarget(We),e.render(t,_),e.setRenderTarget(n);for(let c of a.group.children)wt.has(c.name)&&(c.visible=!0);le.poolView.value=We.texture,le.reflectionWeight.value=1}import*as V from"./lib/three.module.min.js";var bt=[[[0,0,1.35,0,-.6,81.17],[2.48,3.83,1.6,0,-4,95],[8,3.54,1.65,-65,-9,100],[15.6,3.7,1.55,-142,-5,102],[15.52,.18,1.45,180,0,92],[14.9,-3.62,1.66,138,-6,107],[8.5,-3.55,1.65,78,-7,100],[5.23,0,1.17,0,0,98],[7.35,3.31,1.57,180,-3,94],[10,-3.71,1.61,178,-3,98],[0,-1.72,1.5,61,-3,98],[3.2,0,1.65,180,-7,98]],[[0,0,1.65,0,2.6,75],[9,-.75,.85,-12,1,94],[20,-4.45,-.85,-10,3,90],[30,-4.25,-2.55,-24,5,92],[40,-8.27,-.45,-88,6,93],[40,-13.6,-.13,-98,-5,98],[44,-16,-.2,185,-4,100],[28,-4.9,-2.38,172,8,90],[47,3.3,-3.4,5,2,95],[69,-2.7,-3.85,2,3,93],[92,.1,-4.58,-176,5,92],[12,-1.2,.48,46,-6,93]],[[96,0,-4.60137,184,4.9,75],[87,1.74,-4.03,182,5,89],[77,1.28,-3.95,195,6,94],[70,-2.57,-3.9,201,6,95],[64,-2.35,-3.9,223,7,94],[57,-.7,-3.94,211,7,98],[44,-3.6,-3.77,-94,12,93],[24,-5.12,-1.14,0,4,89],[10,-.64,.77,0,4,87],[0,0,1.65,0,2.6,85],[73,-1,-3.65,12,1,100],[92,1,-4.59,-3,4,93]]];var Se=[0,1,2].map(()=>({source:{value:new V.Vector3},map:{value:null},project:{value:new V.Matrix4},confidence:{value:0}})),so=new V.TextureLoader,Pt=bt.map((e,t)=>e.map(([o,a,s,r,i,n],c)=>{let l=new V.Vector3(a,s,-o),u=new V.Vector3(Math.sin(V.MathUtils.degToRad(r)),0,-Math.cos(V.MathUtils.degToRad(r))),p=new V.PerspectiveCamera(2*Math.atan(Math.tan(n*Math.PI/360)*9/16)*180/Math.PI,16/9,.025,800);return p.rotation.order="YXZ",p.rotation.set(i*Math.PI/180,-r*Math.PI/180,0,"YXZ"),p.position.copy(l),p.updateMatrixWorld(),{eye:l,forward:u,matrix:new V.Matrix4().multiplyMatrices(p.projectionMatrix,p.matrixWorldInverse),url:"res/gi"+t+"_"+c+".webp",id:t,j:c,strength:0}})),Mt=e=>(e.job||(e.job=so.loadAsync(e.url).then(t=>(t.flipY=!1,t.anisotropy=2,e.texture=t,e.at=performance.now(),e)).catch(()=>(e.missing=!0,e))),e.job),be=[],kt=0,tt=new V.Vector3;async function Tt(e){kt=e,be=Pt[e],await Mt(be[0]);for(let t of be)t.strength=t.j===0&&!t.missing?1:0}function zt(e,t,o){let a=kt?10:3.7;for(let n of be){tt.subVectors(e,n.eye);let c=tt.length(),l=n.forward.dot(t),u=tt.dot(n.forward);n.raw=Math.exp(-c/a)*(.25+.75*V.MathUtils.smoothstep(l,-.72,.84))*(u<-1?.57:1),n.j===0&&c<a*.57&&(n.raw=Math.max(n.raw,.75*Math.max(0,l))),n.strength+=Math.min(1,o*6)*(n.texture?n.raw-n.strength:-n.strength)}let s=be.slice().sort((n,c)=>c.raw-n.raw);for(let n of s.slice(0,3))n.raw>.045&&!n.job&&Mt(n);let r=be.filter(n=>n.texture).sort((n,c)=>c.strength-n.strength).slice(0,3),i=performance.now();for(let n of r)n.at=i;for(let n of Pt)for(let c of n)c.texture&&i-c.at>3500&&!r.includes(c)&&(c.texture.dispose(),c.texture=null,c.job=null);for(let n=0;n<3;n++){let c=Se[n],l=r[n];c.map.value=(l||r[0])?.texture||null,l&&(c.project.value.copy(l.matrix),c.source.value.copy(l.eye)),c.confidence.value=l?l.strength:0}}var ye={};for(let e=0;e<3;e++)ye["tLight"+e]=Se[e].map,ye["src"+e]=Se[e].source,ye["proj"+e]=Se[e].project,ye["power"+e]=Se[e].confidence;var St=`
uniform mat4 proj0,proj1,proj2;
uniform sampler2D tLight0,tLight1,tLight2,relief;
uniform float power0,power1,power2;
uniform vec3 src0,src1,src2;
vec4 incident(sampler2D mapIn,mat4 projection,vec3 origin,float factor,float span,vec3 P){
 if(factor<.015)return vec4(0.);
 vec4 p=projection*vec4(P,1.);
 if(p.w<.06)return vec4(0.);
 vec2 uv=p.xy/p.w;
 float border=max(abs(uv.x),abs(uv.y));
 if(border>=1.)return vec4(0.);
 vec2 tc=vec2(.5)+uv*vec2(.5,-.5);
 vec4 src=texture2D(mapIn,tc,-.48);
 float reference=log2(p.w+1.)*252./(255.*span);
 float error=abs(src.a-reference);
 float w=(1.-smoothstep(.0029,.009,error))*(1.-smoothstep(.88,1.,border))*factor*factor;
 vec3 dv=P-origin;
 if(P.z<-3.&&P.z>-20.){
    float t=clamp(dot(vec2(-1.34,-7.82)-origin.xz,dv.xz)/max(.0001,dot(dv.xz,dv.xz)),0.,1.);
    vec3 q=origin+dv*t;
    if(q.y<3.84&&q.y>-.35)w*=smoothstep(.089,.165,length(q.xz-vec2(-1.34,-7.82)));
 }
 return vec4(src.rgb*w,w);
}
vec4 irradianceAt(vec3 P,float span){
 vec4 result=incident(tLight0,proj0,src0,power0,span,P)+incident(tLight1,proj1,src1,power1,span,P)+incident(tLight2,proj2,src2,power2,span,P);
 return vec4(result.rgb/max(.001,result.a),smoothstep(.001,.041,result.a));
}
vec4 transfer(float span){return irradianceAt(P,span);}
vec3 bumpNormal(vec3 n,vec2 coords,vec2 sampleXY,float amount){
 vec3 dp1=dFdx(P),dp2=dFdy(P);
 vec2 d1=dFdx(coords),d2=dFdy(coords);
 vec3 b=cross(dp2,n),a=cross(n,dp1);
 vec3 T=b*d1.x+a*d2.x,B=b*d1.y+a*d2.y;
 float inv=inversesqrt(max(1.e-12,max(dot(T,T),dot(B,B))));
 vec2 xy=sampleXY*2.-1.;
 return normalize(n+amount*inv*(xy.x*T-xy.y*B));
}
`;import*as m from"./lib/three.module.min.js";var qe=`
vec3 stormAir(vec3 col,vec3 worldPos,float dist) {
 vec3 ray=(worldPos-cameraPosition)/max(dist,.01);
 float extent=min(dist,88.);
 float scatter=0.;
 for(int j=0;j<4;j++){
   float l=(float(j)+.44)*extent*.25;
   vec3 q=cameraPosition+ray*l;
   vec2 uv=vec2(.013*q.x+.004*q.z,.060*q.z-.285*q.y+.05*q.x);
   vec3 a=texture2D(mist,uv+vec2(clock*.033,clock*.014)).rgb;
   float y=q.y-clamp((q.z+45.)*.106,-6.,2.)+1.75;
   float cover=exp(-.15*y*y);
   float wind=smoothstep(.21,.77,.75*a.r+.25*a.b);
   scatter+=(.08+.92*cover)*(.18+.82*wind);
 }
 vec3 skyLight=vec3(.37,.388,.403)+.33*flash;
 float thin=1.-exp(-scatter*extent*.0075);
 float level=1.-smoothstep(.05,.5,abs(ray.y));
 float side=smoothstep(-.62,.6,-ray.x);
 float veil=smoothstep(9.,78.,dist)*(.18+.33*side)*level;
 return mix(col,skyLight,clamp(.68*thin+.32*veil,0.,.8));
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
`;import*as C from"./lib/three.module.min.js";var y={clock:{value:0},storm:{value:0},flash:{value:0},beam:{value:0},lamp:{value:new C.Vector3},dir:{value:new C.Vector3},red:{value:new C.Vector3},mist:{value:null}},fe=`
uniform float clock, storm, flash, beam, kind;
uniform sampler2D mist, skin, detail, sunAtlas;
uniform vec3 lamp, dir, red, tint;
uniform float repeatScale,reflectionWeight,baked,utility;
 uniform sampler2D poolView;
 uniform mat4 poolProjection;
varying vec3 P,N;
varying vec2 U;
float sq(float a){return a*a;}
float sat(float a){return clamp(a,0.,1.);}
float field(vec2 p){return texture2D(mist,p).r;}
`,Ct=fe+`
void main(){
 P=(modelMatrix*vec4(position,1.)).xyz;
 if(kind>3.5&&kind<5.5&&P.y>1.&&storm>.5){
   float k=min(1.,P.y*.14);float a=clock*.76+dot(P,vec3(.17,.082,.049));P+=k*vec3(sin(a)*.78,cos(a)*.62,sin(a*.84)*.29);
 }
 if(utility>.5&&storm>.5){
    float s=abs(P.z+75.);
    float k=1.-smoothstep(1.,22.,s);
    P.x-=k*(utility>1.5?7.58:max(0.,P.y+8.72))*(.32+.009*sin(clock*2.4));
    P.y-=k*.038*max(0.,P.y+8.72);
 }
 N=normalize(mat3(modelMatrix)*normal);
 U=uv;
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`,Dt=fe+St+`
void main(){
 vec3 V=cameraPosition-P;
 float d=length(V);V=normalize(V);
 vec3 n=normalize(N);if(dot(n,V)<0.)n=-n;
 vec3 L=lamp-P;float l=length(L);
 float b=dot(-normalize(L),dir);
 float torch=beam*smoothstep(.864,.922,b)*(.24+.76*smoothstep(.922,.999,b))*(.27+.73*max(0.,dot(n,normalize(L))))/(.96+.054*l*l);
 float glow=1./(1.+dot(P-red,P-red)*2.);
 vec3 c;
`,co=Dt+`
 vec3 k=vec3(.66,.92,.94);
 vec3 o=vec3(1.,.39,.11);
 vec3 light=vec3(0.,6.34,-17.36);
 vec3 D=normalize(light-P);
 vec3 albedo=texture2D(skin,U).rgb;
 vec3 grain=texture2D(relief,U).rgb;
 if(kind<2.5)n=bumpNormal(n,U,grain.xy,.78);
 float rough=clamp(grain.b,.085,.92);
 float dirt=field(vec2(P.x+.61*P.z,P.y)*.089);
 vec3 R=reflect(-V,n);
 float perp=sat(1.-abs(dot(n,V)));
 vec3 target=P+R*max(0.,(P.z+17.3)/max(.02,-R.z));
 float spec=exp(-.24*sq(target.x)-.10*sq(target.y-6.3))*sat(-R.z*4.);
 float r=length(P.xz-vec2(-1.34,-7.82));
 if(kind>3.5){
   vec2 w=P.xz;float t=clock;
   vec2 uv=w*.139;
   vec2 bump=texture2D(mist,uv+vec2(.01,.025)*t).rg-.5;
   bump+=texture2D(mist,uv*1.6-vec2(.012,.018)*t).gb-.5;
   float ring=cos(r*23.-t*7.1+bump.x*.45)*exp(-r*.59);
   bump+=normalize(w+vec2(1.34,7.82))*ring*.45;
   R=reflect(-V,normalize(vec3(bump.x*.057,1.,bump.y*.061)));
   float fres=.095+.78*pow(1.-sat(V.y),3.);
   vec2 a=(P+R*((P.z+17.33)/max(.001,-R.z))).xy;
   float refl=exp(-sq(a.x*.38)-sq((a.y-4.2)*.35));
   float drip=exp(-sq((P.x+1.34+bump.x*.36)*6.))*exp(-sq((P.z+6.)*.41));
   c=vec3(.015,.055,.055)+fres*k*(.09+.24*dirt+.13*ring+.35*refl)+k*drip*(.36+.36*ring)+k*.52*exp(-r*6.);
   c+=o*(.05+.15*bump.y)*smoothstep(.4,.9,-R.x);
   float safe=.5+.5*sin(clock*.17);
   float sidelight=exp(-sq((abs(P.x)-1.98)*5.));
   c=mix(c,c*vec3(.48,.66,.66),.62);
   if(reflectionWeight>.5){
    vec4 projected=poolProjection*vec4(P,1.);
    vec2 tc=projected.xy/projected.w*.5+.5+bump*.011;
    vec3 reflected=texture2D(poolView,clamp(tc,.002,.998)).rgb;
    c=mix(c,reflected*vec3(.78,.905,.9),.22+fres*.53);
   }else{
    vec3 dBox=(mix(vec3(-4.77,-.6,-17.41),vec3(4.77,6.92,1.94),step(vec3(0.),R))-P)/(R+vec3(.000001));
    vec3 hitPoint=P+R*max(0.,min(dBox.x,min(dBox.y,dBox.z)));
    vec4 stain=irradianceAt(hitPoint,8.);
    c+=k*.062*sidelight*safe;
    c=mix(c,stain.rgb*vec3(.78,.91,.91),stain.a*(.20+fres*.46));
   }
   float hit=exp(-sq((P.x+1.34+bump.x*.19)*11.2))*exp(-sq((P.z+6.32)*.65));
   c*=.75+.18*smoothstep(.18,1.18,r);
   c+=k*(torch*.31+.145*hit+.145*pow(max(0.,ring),1.78)*smoothstep(.025,.29,r));
 }else if(kind>2.5){c=tint*(.84+.32*dirt+.13*sin(clock*1.9));}
 else{
   float shade=.21+.24*smoothstep(.0,1.15,P.y)+.26*max(0.,dot(D,n))+.16*smoothstep(1.,10.,-P.z);
   float edge=1.-smoothstep(3.6,5.05,abs(P.x))*.28;
   float wet=texture2D(mist,U*1.9).g;
   float silver=kind>1.5?.81:.34;
   float sparkle=pow(sat(dot(R,D)),20.)*silver;
   float window=exp(-sq((P.z+7.52)*.64)-sq((P.x+4.5)*.51));
   float gap=.63+.37*cos(58.*P.y+P.x*12.);
   c=albedo*(vec3(.39,.72,.74)*shade*edge*(.63+.62*dirt)+torch*vec3(1.18,1.09,.94));
   c+=k*(sparkle*.33+spec*(.26+.49*perp)*wet+silver*pow(perp,4.)*(.16+.37*wet));
   c+=o*window*(.079+albedo*.49)*gap*(.9+.1*sin(clock*3.));
   c+=vec3(.025,.031,.027)*dirt;
   c*=.8+.2*smoothstep(0.,.25,abs(P.y));
 }
 c+=vec3(.96,.072,.019)*glow*.45;
 float smoke=1.-exp(-d*.023);
 c=mix(c,vec3(.165,.248,.244),smoke);
 // Clip the view ray to the sloping shaft from the rear window.
 vec3 ray=-V;
 float div=-ray.z-.965*ray.y;
 float origin=-cameraPosition.z-10.82-.965*cameraPosition.y;
 float i0=(-2.3-origin)/(abs(div)<.0001?.0001:div);
 float i1=(2.3-origin)/(abs(div)<.0001?.0001:div);
 float enter=max(0.,min(i0,i1)),leave=min(d,max(i0,i1));
 float shaft=0.;
 if(leave>enter){
   float len=(leave-enter)/7.;
   for(int j=0;j<7;j++){
     vec3 q=cameraPosition+ray*(enter+(float(j)+.5)*len);
     float drop=sat((6.01-q.y)/6.36);
     float drift=-q.z-10.82-q.y*.965;
     float h=smoothstep(-.46,.50,q.y)*(1.-smoothstep(6.01,6.44,q.y));
     float along=1.-smoothstep(.32+.11*drop,.86+1.4*drop,abs(drift));
     float across=1.-smoothstep(.98-.51*drop,1.08+1.48*drop*drop+.4*drop,abs(q.x+drop*.09));
     vec3 m=texture2D(mist,vec2(q.x-q.z*.27,q.y+q.z*.33)*.23+vec2(clock*.003,-clock*.009)).rgb;
     float vapor=.47+.72*m.r+.23*m.b;
     float bars=.88+.12*cos(q.x*29.)*exp(-drop*4.);
     shaft+=len*along*across*h*vapor*bars*(.058+.51*exp(-drop*4.3));
   }
 }
 float warm=exp(-sq((P.z+7.55)*.72)-sq((P.x+4.69)*.79));
 c*=vec3(.89,.84,.855);
 if(kind<2.5)c*=.71+.22*sat(P.y*.5)+.32*smoothstep(2.,4.,abs(P.x))*smoothstep(1.,3.4,P.y);
 c+=k*(1.-exp(-shaft))*.845;
 c+=k*.098*exp(-sq((P.x)*.66)-sq((P.z+11.)*.5))*smoothstep(1.,9.,d);
 c+=o*warm*.066;
 c+=k*.083*exp(-sq((abs(P.x)-2.2)*6.)-sq((P.z+7.)*.22))*sat(n.y+.42);
 c+=vec3(.67,.92,.91)*.06*field(P.xz*.48)*smoothstep(4.,9.,-P.z);
 c+=vec3(.74,.97,.91)*exp(-sq(P.x*.45)-sq((P.z+2.9)*1.15))*sat(n.y)*(.08+.49*sq(texture2D(mist,P.xz*.44).g));
 if(kind<2.5){
   vec4 energy=transfer(8.);
   float nearField=smoothstep(.35,1.68,d);
   float reflectivity=(1.-rough)*(.22+.78*pow(1.-sat(dot(V,n)),2.));
   float gleam=pow(sat(dot(R,normalize(vec3(.15,4.3,-12.56)-P))),mix(114.,13.,rough));
   float overhead=pow(sat(dot(R,normalize(vec3(.087,2.69,-7.45)-P))),65.);
   float glaze=pow(sat(dot(R,normalize(vec3(2.09,3.18,-13.28)-P))),55.);
   vec3 shine=k*reflectivity*(gleam*.55+overhead*.39+glaze*.32+spec*.56);
   vec3 incidentColor=energy.rgb*vec3(1.015,1.02,1.015);
   c=mix(c,incidentColor,energy.a*(.51+.385*nearField));
   c+=shine*(.94-.49*energy.a)+torch*(albedo*.81+vec3(.095,.089,.078))*energy.a;
   c+=vec3(.94,.09,.025)*glow*.43*energy.a;
 }
 c+=vec3(.81,.95,.96)*(.048+.14*dirt)*pow(sat(dot(R,normalize(vec3(.08,.84,-1.)))),32.)*step(1.5,kind);
 gl_FragColor=vec4(c,1.);
}`,lo=fe+qe+`
 float sampleSun(vec2 st,float x){
   vec2 r=texture2D(sunAtlas,st).rg;
   float depth=dot(r,vec2(65280.,255.))/640.-48.;
   return smoothstep(.108,.36,depth-x);
 }
`+Dt.slice(fe.length)+`
 vec3 sun=normalize(vec3(.898,.276,-.344));
 vec2 tuv=vec2((-P.z-.383*P.x+30.)/176.,(P.y-.307*P.x+28.)/52.);
 vec2 dx=vec2(.54/4096.,.54/1536.);
 float sunMask=0.;
 if(tuv.x>.001&&tuv.y>.001&&tuv.x<.999&&tuv.y<.999)
 sunMask=(sampleSun(tuv+dx,P.x)+sampleSun(tuv-dx,P.x)+sampleSun(tuv+vec2(dx.x,-dx.y),P.x)+sampleSun(tuv+vec2(-dx.x,dx.y),P.x))*.25;
 vec3 albedo=texture2D(skin,U/repeatScale).rgb*tint;
 vec3 texels=texture2D(relief,U/repeatScale).rgb;
 if(kind<5.5)n=bumpNormal(n,U/repeatScale,texels.xy,.64);
 float patches=field(P.xz*.034);
 float damp=texture2D(mist,P.xz*.11).b;
 float nl=max(0.,dot(n,sun))*(1.-sunMask*.91);
 vec3 R=reflect(-V,n);
 float fres=pow(1.-sat(dot(n,V)),4.);
 float fl=flash*storm;
 float house=1.-smoothstep(.0,1.1,max(abs(P.z+43.)-8.4,abs(P.x+17.8)-5.));
 float occlusion=1.-house*.45*(1.-smoothstep(-1.9,2.,P.y));
 vec3 light=mix(vec3(.295,.318,.342)+vec3(.84,.75,.62)*nl,vec3(.136,.166,.195)+vec3(.056,.064,.07)*nl,storm)+fl*.52;
 if(kind<.5){
   vec3 grain=texture2D(detail,U*.365).rgb;
   vec3 paint=mix(albedo,grain,.25);
   float wet=smoothstep(.44,.57,damp*.65+patches*.39-.07*abs(U.y*.45));
   vec3 reflection=mix(vec3(.84,.89,.93),vec3(.25,.318,.365),storm)+fl*.53;
   float rut=min(abs(abs(U.y)-.916),abs(abs(U.y)-2.28));
   float head=.19*patches+.32*damp+.22*texture2D(mist,P.xz*.061).g+.22*field(P.xz*.71)+.05*field(P.xz*2.21)+.053*exp(-rut*rut*9.)+.019*sin(U.x*.93+U.y*.56);
   wet=smoothstep(.537,.592,head+.007*storm*sin(U.y*5.+clock*8.))*(1.-smoothstep(2.24,3.1,abs(U.y)));
   float ripple=(field(P.xz*.4+vec2(clock*.021,.0))-.5)*.09;
   float bank=1.-smoothstep(.009,.038,abs(head-.55));
   wet=clamp(wet+bank*.23*(field(P.xz*.85+vec2(clock*.03,0.))-.5),0.,1.);
   float dark=smoothstep(-.08,.63,-R.x+.17*R.y+storm*.24);
   reflection*=.71+.29*field(vec2(R.z,R.x)*2.+ripple)-dark*.67;
   reflection*=.64+.36*smoothstep(-.27,.068,R.x+ripple-.035);
   float blade=field(P.xz*.165+vec2(clock*.019,0.));
   reflection+=storm*(.072+.049*blade);
   paint*=.69+.78*field(P.xz*.83);
   paint*=1.-smoothstep(.28,.57,head)*.48;
   c=mix(paint*light*.94,reflection*(.25+.76*pow(fres,.53))+.085*paint,wet);
   c+=.18*pow(max(0.,dot(R,sun)),44.)*wet;
   c+=vec3(.05,.056,.06)*storm*(.49+.51*damp);
   float lane=(1.-smoothstep(.035,.063,abs(U.y)))*step(.425,fract((U.x+1.8)/5.62));
   c+=vec3(.32,.29,.245)*lane*smoothstep(.39,.78,field(U*.95))*(1.-wet)*(.87-.7*storm);
   c*=1.-.29*smoothstep(2.55,3.11,abs(U.y));
 }else if(kind<1.5){
   vec3 turf=texture2D(detail,U*.069).rgb;
   c=mix(albedo,turf*vec3(1.16,.98,.69),.19+.54*patches)*light*(.57+.61*damp);
 }else if(kind<2.5){
   c=vec3(.16,.225,.24)*(.3+.9*fres+.31*damp)*(1.-storm*.61)+fl*.2;
 }else{
   c=albedo*light*(.81+.3*patches)+vec3(.083,.093,.093)*fres;
 }
 c*=1.-.18*sunMask*(1.-storm);
 float shadow=1.-smoothstep(.0,.75,max(abs(P.z+44.+3.)-10.,abs(P.x+20.)-6.2));
 c*=occlusion*(1.-.18*shadow*(1.-smoothstep(-1.77,1.,P.y)));
 if(kind>5.5)c*=.74;
 if(kind>2.5&&kind<3.5&&P.y>-.8&&P.y<4.5&&abs(P.z+43.)<8.&&abs(P.x+17.8)<5.1){
   float window=exp(-sq((P.x+15.74)*.69)-sq((P.y-1.26)*1.26));
   c+=window*vec3(.58,.43,.27)*(.36+.48*storm);
 }
 if(kind>3.5&&kind<5.5)c+=flash*.17;
 c+=vec3(.98,.072,.019)*glow*.81+torch*(albedo+.17)*vec3(1.,.93,.78);
 vec3 fog=mix(vec3(.57,.627,.636),vec3(.124,.151,.174),storm)+fl*.28;
 float h=exp(-d*mix(.00134,.019,storm));
 float dust=storm*(.11+.21*field(P.xz*.018+vec2(clock*.043,0.)))*smoothstep(.0,27.,d);
 c=mix(fog,c,h*(1.-dust));c+=storm*.054*field(P.xz*.047+vec2(clock*.081,.0))*smoothstep(3.,18.,d);
 vec3 mid=mix(cameraPosition,P,.42);
 float blown=field(vec2(mid.x-mid.y*.48,mid.y+mid.z*.064)*vec2(.03,.16)+vec2(clock*.069,clock*.011));
 float low=smoothstep(-1.6,1.6,mid.y+6.7)*(1.-smoothstep(-3.,4.,mid.y));
 float spray=storm*smoothstep(2.,38.,d)*(.28+.72*low);
 c+=vec3(.086,.096,.108)*spray*smoothstep(.02,.99,blown);
 c+=vec3( .021,.023,.026)*storm*smoothstep(.0,10.,d);
 if(kind<.5)c+=vec3(.21,.193,.181)*pow(field(U*.685),4.);
 c*=1.-.055*storm;
 if(kind<4.5){
   vec4 energy=transfer(8.);
   float weight=baked*energy.a*(.5+.4*smoothstep(.75,3.25,d));
   if(kind<.5){
    weight*=.74;
    float spot=pow(sat(dot(R,normalize(vec3(.73,.18,-.62)))),45.);
    c+=spot*.18*(1.-texels.b)*(.87-.61*storm);
   }
   if(kind>.5&&kind<1.5)weight*=.65;
   if(utility>.5)weight=0.;
   vec3 specular=baked*vec3(.91,.845,.71)*(1.-texels.b)*pow(sat(dot(R,sun)),mix(125.,9.,texels.b))*(1.-.79*storm)*.34;
   if(kind>1.5&&kind<2.5){
     specular+=vec3(.31,.414,.477)*(.31+.69*fres)*sat(.3+R.y*.55)*(1.-.66*storm);
   }
   c=mix(c,energy.rgb,weight)+specular;
   c+=weight*(vec3(.95,.093,.023)*glow*.75+torch*(albedo+.18)*vec3(1.,.93,.78)+fl*.18);
 }
 if(storm>.5){
    if(utility>.5)c=mix(c,vec3(.044,.054,.059)+albedo*.072+.16*flash,.90);
    if(kind>3.5&&kind<4.5)c*=mix(1.,.22,smoothstep(2.,16.,P.y));
    if(kind>5.5)c*=.68;
    c=stormAir(c,P,d);
 }else if(d>105.){
    c=distantHills(c,P,d);
 }
 gl_FragColor=vec4(c,1.);
}`,fo=fe+qe+`
void main(){
 vec3 r=normalize(P-cameraPosition);
 float t=clock*.0027;
 float z=max(r.y,0.);
 vec2 uv=vec2(-r.z,r.x)*.149/(z+.155);
 vec3 billow=texture2D(skin,uv+vec2(.19+t,.34)).rgb;
 vec3 stretch=texture2D(skin,uv*vec2(.74,1.96)+billow.r*.027+t).rgb;
 float density=dot(stretch.xy,vec2(.61,.26))+.16*billow.b+.029;
 float cloud=smoothstep(.42,.655,density)*(.85-.34*z)*smoothstep(.0,.09,z);
 vec3 sky=mix(vec3(.85,.872,.84),vec3(.275,.408,.474),pow(z,.42));
 vec3 clouds=mix(vec3(1.,.97,.89),vec3(.54,.585,.58),smoothstep(.43,.82,density));
 vec3 bg=mix(sky,clouds,cloud);
 float distant=field(vec2(atan(r.x,r.z)*.47,.027))*.056+field(vec2(atan(r.x,r.z)*1.13,.93))*.014-.051;
 float ridge=1.-smoothstep(.006+distant,.011+distant,r.y);
 vec2 mt=vec2(atan(r.x,r.z),r.y);
 vec3 farColor=mix(vec3(.32,.362,.371),vec3(.245,.29,.30),smoothstep(.008,.085,distant-r.y))*(.89+.21*field(mt*vec2(1.2,2.95)));
 farColor*=.85+.24*smoothstep(-.026,.004,r.y-.026*field(vec2(mt.x*.97,.45)));
 farColor=mix(farColor,vec3(.428,.499,.531),.58)+.047*(field(mt*vec2(34.,41.))-.5);
 bg=mix(bg,farColor,ridge);
 float ink=.51*storm;
 vec3 sum=vec3(0.);float through=1.;
 for(int n=0;n<4;n++){
  float j=float(n)*1.55;
  vec3 v=vec3(-r.z,r.x,r.y)+vec3(-cameraPosition.z-48.,cameraPosition.x,cameraPosition.y)/(153.+j*75.+j*j*6.5);
  vec2 a=vec2(.57*v.x+.81*v.y+.37*v.z,-.659*v.y+.715*v.z);
  vec2 q=a*vec2(.732,.681)+vec2(.37+j*.013,.514+j*.03+ink*.123);
  vec3 g=texture2D(skin,q-vec2(t*.29,t*.18)).rgb;
  vec3 b=texture2D(skin,q*vec2(.85,3.2)+g.r*.124+vec2(t,.0)).rgb;
  vec3 w=texture2D(skin,q*vec2(1.02,13.4)+g.r*.35+b.r*.119+vec2(-2.94*t+.1,.0)).rgb;
  float path=-v.y+.927*v.z+.217*v.z*v.z-.608+ink+.039*j+.025*sin(t*9.+j);
  float body=path+.35*(g.r-.51)+.122*(b.r-.47)+.076*(w.r-.43)+.04*(w.g-.51);
  float cover=sat(smoothstep(-.021,.035,body)*.957+smoothstep(-.196,.143,body)*.45);
  float lit=pow(sat(.76*w.r+.24*w.g+.394*b.r),5.)*exp(-abs(body)*8.);
  vec3 layer=vec3(.045,.067,.074)+vec3(.092,.131,.142)*(.07+lit+.159*g.g+j*.066);
  sum+=through*layer*cover;through*=1.-cover;
 }
 bg=bg*through*(1.-storm*.30)+sum+flash*storm*(.13+stretch.g*.42);
 if(storm>.5){
   bg+=vec3(.23,.252,.285)*through;
   bg=stormAir(bg,P,length(P-cameraPosition));
 }
 gl_FragColor=vec4(bg,1.);
}`;function po(e){return new C.ShaderMaterial({side:C.DoubleSide,transparent:!0,depthWrite:!1,uniforms:{...y,skin:{value:e.field}},vertexShader:fe+`
 void main(){
  P=position;U=uv;N=normal;
  float t=clock*.27;
  float a=dot(P,vec3(.019,.044,-.073));
  float f=(.16+.84*U.x*U.x)*(1.61+U.y*.011);
  float k=(1.-.54*storm)*U.y;
  P+=vec3(-k*.45,k*.395,-.5*cos(2.5*t+a*3.))+f*vec3(sin(t*1.17-a*.68),cos(a*.981-t*1.21),-sin(t+a));
  gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`,fragmentShader:fe+`
 void main(){
  vec3 v=normalize(P-cameraPosition);
  vec2 a=vec2((-P.z-.21*P.y)*.019,(P.x*.27+P.y*.49)*.018);
  vec3 g=texture2D(skin,a+.001*clock).rgb;
  vec3 b=texture2D(skin,a*vec2(1.6,11.6)+g.r*.14-vec2(clock*.007,0.)).rgb;
  float f=pow(sat(b.r*.63+b.g*.41),4.);
  float op=(1.-.39*storm)*(.23+.77*(1.-smoothstep(.59,1.,U.x)))*(.82+.45*g.r-.115*g.b);
  vec3 filamentColor=vec3(.033,.054,.061)+vec3(.11,.169,.157)*(.22*g.g+g.r*f*1.9);
  if(storm>.5)filamentColor=mix(filamentColor,vec3(.33,.35,.36),.35*(1.-smoothstep(.075,.46,abs(v.y))));
  gl_FragColor=vec4(filamentColor,op);
 }`})}var uo={JetMetal:["rust",1.5,3,[.22,.24,.27]],Bracket:["rust",1.86,3,[.37,.31,.25]],Bolt:["rust",.66,3,[.78,.72,.68]],Wreck:["rust",1.4,3,[.7,.64,.58]],OldGuard:["rust",1.7,3,[.77,.68,.61]],Ruin:["wall",2.6,4,[.91,.86,.79]],Rocks:["earth",2.1,5,[.78,.68,.54]],PineTree:["wood",2,6,[.13,.22,.17]],SnagTree:["wood",2,6,[.23,.22,.17]],Asphalt:["asphalt",2.61,0,[1,1,1]],Loam:["earth",4.44,1,[1.15,1,.82]],Heath:["grass",55,1,[.58,.74,.72]],Scree:["earth",2.72,3,[.71,.67,.57]],Guard:["rust",2.19,3,[.97,.84,.72]],Oxide:["rust",1.9,3,[1,.82,.71]],Mast:["wood",1.7,3,[.47,.4,.38]],Timber:["wood",1.34,3,[.76,.66,.55]],Iron:["rust",2,3,[.34,.31,.33]],Conductor:["wall",2,3,[.049,.055,.05]],Glass:["wall",3,2],Pane:["wall",3,2],Zinc:["wall",2,3,[.49,.47,.44]],Sage:["wall",2,3,[.41,.55,.47]],JetIvory:["wall",2,3,[1.35,1.28,1.24]],JetStripe:["wall",2,3,[.7,.16,.11]]},qt={GlassBright:[1,1.3,1.3],Glass:[.91,1,1],GlassDim:[.48,.7,.76],Frost:[.87,1.1,1.18],Bulb:[1.6,.81,.31],Warm:[.54,.27,.116],Dark:[.036,.046,.042]};function jt(e,t,o){if(e==="Void")return po(o);let[a,s=1,r=3,i=[1,1,1]]=t?[e,1,qt[e]?3:/Surface|Shallow/.test(e)?4:/Steel|Iron|Copper|Hoist|Boom/.test(e)?2:1,qt[e]]:uo[e]||["wall",3.34,3];return new C.ShaderMaterial({uniforms:{...y,...ye,...le,utility:{value:!t&&/^(Mast|Conductor|Bracket)$/.test(e)?e==="Conductor"?2:1:0},baked:{value:/Jet|Mast|Bracket|Conductor|Tree|Bolt/.test(e)?0:1},relief:{value:o["n"+a]||o.mist},sunAtlas:{value:o.sun||o.mist},skin:{value:o[a]||o.mist},detail:{value:r===0?o.road:o.grass||o.mist},kind:{value:r},tint:{value:new C.Vector3(...i)},repeatScale:{value:s}},vertexShader:Ct,fragmentShader:t?co:lo,side:C.DoubleSide})}function Rt(e){let t=new C.Mesh(new C.SphereGeometry(850,30,16),new C.ShaderMaterial({vertexShader:Ct,fragmentShader:fo,side:C.BackSide,depthWrite:!1,uniforms:{...y,utility:{value:0},skin:{value:e.field}}}));return t.renderOrder=10,t}var At={ward:"nTile nIron nPlaster nSteel nTrim nDeck nEdge nEnamel nSling nHoist nBoom nCopper mist Tile Iron Plaster Steel Trim Deck Edge Enamel Sling Hoist Boom Copper",vale:"nasphalt ngrass nearth nwall nrust nwood nroad sun field meadow fir mist asphalt grass earth wall rust wood road"};var Ie={},Pe={},mo=new m.TextureLoader,Ee=(e,t,o)=>e+(t-e)*o,re=(e,t,o)=>Math.min(o,Math.max(t,e));function ho(e){let t=new DataView(e),o=t.getUint32(0,!0),a=JSON.parse(new TextDecoder().decode(new Uint8Array(e,4,o))),s=o+4,r=[];for(let[i,n,c,l,u]of a.groups){let p=new m.BufferGeometry,b=new Float32Array(n*3),P=new Int8Array(n*3),x=new Float32Array(2*n);for(let w=0;w<5;w++)for(let h=0;h<n;h++){let z=l[w]+u[w]*t.getUint16(s,!0);s+=2,w<3?b[h*3+w]=z:x[h*2+w-3]=z}for(let w=0;w<3;w++)for(let h=0;h<n;h++)P[h*3+w]=t.getInt8(s++);let M=n<65536?new Uint16Array(c):new Uint32Array(c);new Uint8Array(M.buffer).set(new Uint8Array(e,s,M.byteLength)),s+=M.byteLength,p.setIndex(new m.BufferAttribute(M,1)),p.setAttribute("position",new m.BufferAttribute(b,3)),p.setAttribute("normal",new m.BufferAttribute(P,3,!0)),p.setAttribute("uv",new m.BufferAttribute(x,2)),p.computeBoundingSphere(),r.push([i,p])}if(s!==e.byteLength)throw Error("mesh length");return{meta:a,geo:r}}async function vo(e){let t=await fetch("res/"+e+".bin?v=4");if(!t.ok)throw Error("mesh "+t.status);let o=t.body.pipeThrough(new DecompressionStream("gzip"));return ho(await new Response(o).arrayBuffer())}async function xo(e){let t=Pe[e];t||(t=await mo.loadAsync("res/"+e+(e==="sun"?".png":".webp")+"?v=4"),t.wrapS=t.wrapT=m.RepeatWrapping,t.anisotropy=e==="asphalt"||e==="Deck"?4:1,t.flipY=!1,e==="sun"&&(t.minFilter=t.magFilter=m.NearestFilter,t.generateMipmaps=!1),Pe[e]=t)}function go(e,t){let o=e*100,a=t*100,s=Math.abs(a),r=o<=654&&a>=(o<458?-191:-119)&&a<=191;return o<-158||o>1640||s>442||o>268&&o<1451&&s<257&&!r||o<196&&s>300||o>191&&o<281&&a<-157||o>126&&o<272&&a<-149&&a>-204||o>448&&o<570&&a>195&&a<347||o>454&&o<552&&a>78&&a<=195}function wo(e,t){let o=0;if(Math.abs(t)<2.07&&e>=2.77&&e<7.16)for(let a=0;a<12;a++){let s=re((e-(a<5?2.9+.48*a:5.3+.32*(a-5))+.1)*5,0,1);o-=(a<5?.09:.15)*s*s*(3-2*s)}return o}var yo=[[[-44,16],[21,34],[45,65],[70,107],[119,144]],[[-30,-9],[17,32],[56,100],[112,162]]];function Bt(e,t,o,a){let s=e-o,r=t-a;return Math.abs(s)>8.2||Math.abs(r)>5.21?!1:r>4.42?Math.abs(s+3)>.63:Math.abs(s)>7.45||r<-4.44||Math.abs(s-.95)<.39&&r<3||s<-2.2&&Math.abs(r+1)<.38}function bo(e,t){let o=r=>{let i=(r+91)*900/271,n=Math.floor(i);return Ee(e.road[n],e.road[n+1],i-n)*.001};function a(r,i){if(t)return wo(r,i);let n=o(r),c=i-n;if(Math.abs(c)<3.72)return-.135*r+.119*(Math.max(0,r-38)+Math.log1p(Math.exp(-Math.abs(r-38)*.44))/.44)+.28*Math.sin(r*.101)+.13*Math.sin(r*.24)-.009*c*c;if(Math.abs(r-43)<8&&Math.abs(i+17.8)<5.65)return-1.77;if(Math.abs(r-49)<8&&Math.abs(i-22)<5.65)return-11.02;let l=(r+42)/.75,u=Math.floor(l),p=re(((i-n)/(1-Math.sign(i-n)*n*.01)+38)*107/76-1,0,102.999),b=Math.floor(p),P=u*104+b,x=e.ground;return Ee(Ee(x[P],x[P+1],p-b),Ee(x[P+104],x[P+105],p-b),l-u)*.01}function s(r,i){if(t)return go(r,i);if(r<-28||r>139||Math.abs(i)>30)return!0;let n=i-o(r);return!(y.storm.value>.5&&(n<0?[8,28,51,89]:[22,85]).some(l=>Math.abs(r-l)<1.55))&&Math.abs(Math.abs(n)-3.2)<.36&&yo[n>0?1:0].some(([l,u])=>r>l-.19&&r<u+.19)||Bt(r,i,43,-17.8)||Bt(r,i,49,22)||Math.abs(r-114)<5&&Math.abs(i+18)<4.78&&(Math.abs(r-114)>1.54||i<-19.68)?!0:r>29.9&&r<33&&Math.abs(i+14.76)<.45}return{altitude:a,blocked:s,center:o}}function Po(e,t){let o=new m.Group;for(let a of[!0,!1]){let s=[],r=[],i=[],n=[],c=775,l=()=>(c=Math.imul(c,1664525)+1013904223>>>0)/4294967296;for(let b of a?["Pine","Fir","Snag"]:["Bentgrass0","Bentgrass1","Bentgrass2","Vetch"]){let P=e[b];for(let x=0;x<P.length;x+=5){let M=P[x]*.01,w=P[x+1]*.01,h=P[x+2]*.01,z=P[x+3]*.01,X=P[x+4]*Math.PI/180;if(a&&Math.abs(M)<32&&t[b+"Tree"]){let G=t[b+"Tree"].clone();G.position.set(M,w,h),G.rotation.y=-X,G.scale.setScalar(z),o.add(G);continue}let I=b==="Vetch"||b==="Snag"?3:Math.floor(l()*3),T=.61+l()*.58,N=a?0:Math.floor(I/2)*.5,f=a?I*.25:I%2*.5,R=a?.25:.5,S=a?1:.5,A=a?z*3:z*(I===3?.71:.97),U=z*(a?12:I===3?.81:1.11);for(let G=0;G<2;G++){let Me=X+G*Math.PI*.5,ce=A*Math.cos(Me),O=A*Math.sin(Me),J=s.length/3,k=w-(a?.33:.165)*z;s.push(M-ce,k,h-O,M+ce,k,h+O,M+ce,k+U,h+O,M-ce,k+U,h-O),i.push(f,N+S,f+R,N+S,f+R,N,f,N);for(let xe of[0,0,1,1])r.push(T,xe,a?1:0);n.push(J,J+1,J+2,J,J+2,J+3)}}}let u=new m.BufferGeometry;u.setAttribute("position",new m.Float32BufferAttribute(s,3)),u.setAttribute("color",new m.Float32BufferAttribute(r,3)),u.setAttribute("uv",new m.Float32BufferAttribute(i,2)),u.setIndex(n);let p=new m.ShaderMaterial({uniforms:{...y,sheet:{value:Pe[a?"fir":"meadow"]}},vertexColors:!0,side:m.DoubleSide,vertexShader:`
  uniform float clock,storm;varying vec3 C;varying float d;varying vec2 tc;varying vec3 wp;
  void main(){vec3 p=position;float w=sin(p.x*.47+p.z*.19+clock*3.)+.42*sin(p.z*1.68+clock*4.4);p.x-=color.g*((.041+.23*storm)*(.55+.65*w)+storm*.26*color.b);C=color;wp=p;d=length(p-cameraPosition);tc=uv;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,fragmentShader:`varying vec3 C;varying float d;varying vec2 tc;varying vec3 wp;uniform float storm,flash;uniform sampler2D sheet,mist;uniform float clock;
  ${qe}
  void main(){vec4 tap=texture2D(sheet,tc,-.46);
    float cutoff=mix(.39,.18,smoothstep(2.,23.,d));if(tap.a<cutoff)discard;
    vec3 fog=mix(vec3(.335,.401,.411),vec3(.105,.127,.134),storm)+flash*.28;
    vec3 base=tap.rgb*mix(vec3(.78,.74,.66),vec3(.167,.23,.293),storm)*C.r*(.67+.43*C.g)*(1.+flash);
    vec3 mid=mix(cameraPosition,wp,.42);
    float blown=texture2D(mist,vec2(mid.x-mid.y*.48,mid.y+mid.z*.064)*vec2(.03,.16)+vec2(clock*.069,clock*.011)).r;
    vec3 haze=vec3(.027,.031,.034)*storm*(.32+.68*blown)*smoothstep(2.,39.,d);
    float edgeLight=mix(1.,.57,C.b);
    vec3 rgb=mix(fog,base*edgeLight,exp(-d*mix(.00235,.026,storm)))+haze;
    if(storm>.5)rgb=stormAir(rgb,wp,d);
    else{
      float broad=texture2D(mist,wp.xz*.032).g;
      rgb*=mix(.79+smoothstep(.19,.67,broad)*.43,1.,C.b);
      rgb*=1.-.55*smoothstep(2.6,5.7,wp.x)*(1.-C.b);
    }
    gl_FragColor=vec4(rgb,1.);}`});o.add(new m.Mesh(u,p))}return o}function Mo(e){let t=e?520:1900,o=[];for(let i=0;i<t;i++){let n=Math.random(),c=Math.random(),l=Math.random();o.push(n,c,l,0,n,c,l,1)}let a=new m.BufferGeometry;a.setAttribute("position",new m.Float32BufferAttribute(o,4));let s=new m.ShaderMaterial({uniforms:y,transparent:!0,depthWrite:!1,blending:m.AdditiveBlending,vertexShader:`
 uniform float clock;varying float f;
 void main(){vec3 p=position;float e=mod(float(gl_VertexID),2.);
 `+(e?`
 float q=fract(clock*.81+p.y);
 float a=p.x*6.283;
 float r=p.z*(.032+.044*q);
 vec3 pos=vec3(-1.34+r*cos(a),3.85-4.16*q*q-.053*e,-7.82+r*sin(a));f=.15+.61*pow(p.z,4.);
 if(p.x<.2){pos=vec3(-1.34+.24*q*cos(a*5.),-.31+.62*q*(1.-q)*p.z-.041*e,-7.82+.24*q*sin(a*5.));f=.21;}
 `:`
 vec3 pos=cameraPosition+mod((p-.5)*vec3(22.,9.,22.)+vec3(-5.,-8.,.6)*clock,vec3(22.,9.,22.))-vec3(11.,4.5,11.);
 f=.035+.11*p.z;pos+=vec3(-.108,-.177,.02)*e;
 `)+`
 gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);}`,fragmentShader:"varying float f;void main(){gl_FragColor=vec4(.69,.86,.88,f);}"}),r=new m.LineSegments(a,s);return r.frustumCulled=!1,r}async function ko(e){let t=e==="ward",[{meta:o,geo:a}]=await Promise.all([vo(e),...At[e].split(" ").map(xo)]),s=new m.Group,r={};y.mist.value=Pe.mist;for(let[n,c]of a){let l=new m.Mesh(c,jt(n,t,Pe));l.name=n,n.endsWith("Tree")?r[n]=l:s.add(l)}let i=Mo(t);return s.add(i),t||s.add(Rt(Pe),Po(o,r)),{group:s,rain:i,...bo(o,t),setStage(n){for(let c of s.children)c.name&&(["Ruin","Wreck","Rocks"].includes(c.name)&&(c.visible=n===2),["OldGuard","JetIvory","JetStripe","JetMetal","Bolt"].includes(c.name)&&(c.visible=n===1))}}}async function Vt(e){let t=e?"vale":"ward";return Ie[t]||(Ie[t]=ko(t).catch(o=>{throw delete Ie[t],o})),await Ie[t]}import*as ae from"./lib/three.module.min.js";import*as d from"./lib/three.module.min.js";var Ce=new d.MeshStandardMaterial({color:3883068,roughness:.68}),De=new d.MeshStandardMaterial({color:1777696}),Yo=new d.MeshStandardMaterial({color:14406839}),je=e=>new d.MeshBasicMaterial({color:e});function $(e,t,o,a,s,r){let i=new d.Mesh(t,o);return i.position.set(a,s,r),e.add(i),i}var Q=(e,t,o,a,s,r,i,n)=>$(e,new d.BoxGeometry(r,i,n),t,o,a,s);function Lt(){let e=new d.Group;Q(e,Ce,0,.045,0,.41,.09,.37),Q(e,De,0,.48,0,.081,.88,.081),Q(e,Ce,0,.94,0,.29,.39,.21),Q(e,De,0,.983,.11,.245,.22,.018),Q(e,je(15255953),0,1.04,.121,.19,.05,.01);for(let i=-2;i<3;i++)Q(e,Ce,0,.925+i*.016,.125,.18,.007,.01);for(let i of[-1,1])Q(e,De,.16*i,1.01,0,.023,.68,.026);$(e,new d.CylinderGeometry(.123,.126,.07,14),Ce,0,1.15,0);let t=$(e,new d.CylinderGeometry(.089,.098,.16,16),je(16725266),0,1.254,0);$(e,new d.CylinderGeometry(.102,.102,.026,16),De,0,1.346,0);let o=document.createElement("canvas");o.width=o.height=128;let a=o.getContext("2d"),s=a.createRadialGradient(64,64,0,64,64,64);for(let[i,n]of[[0,1],[.06,.87],[.18,.4],[.44,.12],[1,0]])s.addColorStop(i,"rgba(255,42,13,"+n+")");a.fillStyle=s,a.fillRect(0,0,128,128);let r=new d.Sprite(new d.SpriteMaterial({map:new d.CanvasTexture(o),blending:d.AdditiveBlending,depthWrite:!1}));return r.position.y=1.26,e.add(r),{root:e,update(i,n){let c=.7+.28*Math.sin(i*4);r.scale.setScalar((1.28+Math.min(3,n*.092))*c),t.material.color.setRGB(1.5*c,.072*c,.019),e.rotation.y=Math.atan2(y.lamp.value.x-e.position.x,y.lamp.value.z-e.position.z)}}}function Ft(e){let t=new d.Group,o=[],a=new d.MeshStandardMaterial({color:3489081,roughness:.94}),s=new d.MeshStandardMaterial({color:2106402,roughness:.72}),r=e==="right"?1:-1,i=(n,c,l,u,p,b,P,x)=>{let M=$(n,new d.SphereGeometry(1,9,7),c,l,u,p);return M.scale.set(b,P,x),M};i(t,a,0,0,0,.047,.027,.06),i(t,s,0,5e-4,.057,.038,.025,.043),Q(t,s,0,0,.061,.083,.053,.031),Q(t,Ce,0,.029,.061,.05,.006,.027),Q(t,je(14969401),0,.033,.061,.028,.002,.006);for(let n=0;n<4;n++){let c=new d.Group;c.position.set(r*(n-1.5)*.021,0,-.037+Math.abs(n-1)*.005),t.add(c);let l=[.041,.046,.042,.032][n];i(c,a,0,0,-l*.42,.011,.012,l*.64);let u=i(c,s,0,-.012,-l-.012,.0105,.011,l*.55);u.rotation.x=-.72,o.push(c)}return i(t,s,-r*.045,-.005,-.02,.015,.018,.038).rotation.y=r*.62,t.rotation.order="YXZ",{root:t,pose(n,c){o.forEach((l,u)=>{l.rotation.x=-.16-1.31*(u?n:c)-u*.062})}}}function Ut(){let e=new d.Group,t=new d.ShaderMaterial({side:d.DoubleSide,uniforms:y,vertexShader:`
 varying vec3 p,n;
 uniform float clock,storm;
 void main(){
    p=position;
    float flutter=pow(clamp(1.-p.y*.73,0.,1.),2.);
    p.x+=flutter*(.026+.075*storm)*sin(clock*3.+p.z*8.+p.y*4.);
    p.z+=flutter*.018*cos(p.x*29.+clock*2.);
    n=normal;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
 }`,fragmentShader:`
 varying vec3 p,n;
 uniform sampler2D mist;
 void main(){
   float fray=texture2D(mist,p.xy*vec2(2.,.15)+p.z*.3).r;
   float key=dot(normalize(n),normalize(vec3(.71,1.,-.6)));
   float light=(.38+.79*fray)*(.036+.16*pow(abs(key),4.));
   gl_FragColor=vec4(vec3(.52,.69,.64)*light,1.);
 }`}),o=(s,r,i)=>{let n=new d.BufferGeometry,c=[],l=[],u=50;for(let p=0;p<s.length;p++){let[b,P,x,M,w]=s[p];for(let h=0;h<u;h++){let z=h/u*Math.PI*2,X=z*i+r+b*2.5,I=1+(.052+.054*(1-b*.56))*Math.sin(X)+.026*Math.sin(X*2+z*3),T=p===0?.1*Math.sin(X*1.7)+.043*Math.cos(X*.62):0;if(c.push(P+M*Math.sin(z)*I,b+T,x+w*Math.cos(z)*I),p){let N=p*u+h,f=p*u+(h+1)%u;l.push(N-u,f-u,N,N,f-u,f)}}}n.setAttribute("position",new d.Float32BufferAttribute(c,3)),n.setIndex(l),n.computeVertexNormals(),$(e,n,t,0,0,0)};o([[.035,0,-.039,.285,.197],[.19,-.013,-.04,.26,.185],[.42,.019,-.024,.204,.155],[.66,.011,-.01,.163,.124],[.94,.013,0,.154,.124],[1.16,-.016,-.045,.124,.113],[1.36,-.029,-.036,.169,.128],[1.43,-.023,-.019,.194,.116],[1.52,-.012,.02,.153,.105],[1.58,.017,.052,.091,.064],[1.63,.026,.05,0,0]],.3,12);for(let s of[-1,1]){o([[.565,.26*s,.105,.052,.059],[.77,.231*s,.092,.052,.064],[1.065,.213*s,-.035,.054,.062],[1.32,.175*s-.023,-.019,.067,.08],[1.43,.152*s-.027,-.026,.071,.073],[1.485,.125*s-.024,-.02,.024,.026]],s,6);for(let r=0;r<4;r++)$(e,new d.CapsuleGeometry(.008,.137-r*.008,4,6),De,s*(.222+.017*r),.53+r*.01,.127).rotation.x=-.23}o([[1.32,.09,.068,.087,.073],[1.49,.057,.065,.131,.108],[1.62,.044,.073,.133,.128],[1.71,.029,.064,.112,.115],[1.77,.007,.053,.072,.078],[1.79,.006,.05,0,0]],.29,8);let a=$(e,new d.SphereGeometry(.091,22,16),je(329479),.053,1.586,.146);a.scale.set(.84,1.25,.7),a.rotation.z=.32;for(let s of[-1,1])$(e,new d.SphereGeometry(.005,8,6),je(11114878),s*.032+.047,1.594+s*.009,.205);return e}function Wt(){let e=document.createElement("canvas");e.width=1024,e.height=144;let t=e.getContext("2d"),o=new d.CanvasTexture(e);o.colorSpace=d.SRGBColorSpace;let a=new d.Mesh(new d.PlaneGeometry(1.74,.245),new d.MeshBasicMaterial({map:o,transparent:!0,depthTest:!1,depthWrite:!1,side:d.DoubleSide}));a.renderOrder=100,a.visible=!1;let s;return{plane:a,show(r){if(s===r)return;s=r,a.visible=!!r,t.clearRect(0,0,e.width,e.height),t.font='42px "Microsoft YaHei",sans-serif',t.textAlign="center";let i=Math.min(1020,t.measureText(r).width+76);t.fillStyle="rgba(3,9,9,.74)",t.fillRect(512-i/2,22,i,100),t.fillStyle="#f6f2e9",t.fillText(r,512,88,975),o.needsUpdate=!0}}}var ot={},L,Ge;function It(){try{L??(L=new AudioContext),L.state!=="running"&&L.resume().catch(()=>{})}catch{}}function He(){Ge&&(Ge.stop(),Ge=null)}async function Re(e,t=.33,o=!1,a=()=>!0){if(L)try{let r=await(ot[e]??(ot[e]=fetch("res/"+e+".wav").then(c=>c.arrayBuffer()).then(c=>L.decodeAudioData(c))));if(!a())return;let i=L.createBufferSource(),n=L.createGain();i.buffer=r,n.gain.value=t,i.loop=o,o&&(He(),Ge=i),i.connect(n).connect(L.destination),i.start()}catch{}}function Et(e){if(!L)return;let t=L.createBuffer(1,Math.floor(.17*L.sampleRate),L.sampleRate),o=t.getChannelData(0);for(let r=0;r<o.length;r++)o[r]=(Math.random()-.5)*.42*(1-r/o.length)**3;let a=L.createBiquadFilter(),s=L.createBufferSource();s.buffer=t,a.frequency.value=e?1310:560,s.connect(a).connect(L.destination),s.start()}var Ht=new ae.Vector3(0,1,0),Y=new ae.Vector3,rt=new ae.Vector3,Xe=new ae.Quaternion,Gt=e=>Math.abs(e)>.165?Math.sign(e)*(Math.abs(e)-.165)/.835:0;function To(e){let t=e?.axes||[],o=t.length>=4?2:0;return[Gt(t[o]||0),Gt(t[o+1]||0)]}function zo(e,t,o){let a=t.clone().sub(e.position);e.rotation.y+=o,e.position.add(a).sub(a.applyAxisAngle(Ht,o))}function Xt(e,t,o,a){let s=[],r=new Set,i=e.domElement,n=document.querySelector("#pad"),c=0,l=0,u,p,b=!1,P=null,x=0,M=matchMedia("(pointer:coarse)").matches;M&&document.querySelector("#hud").classList.add("touch");let w=new ae.Vector3,h=new ae.Quaternion;for(let f=0;f<2;f++){let R=e.xr.getControllerGrip(f);t.add(R);let S,A;R.addEventListener("connected",U=>{A=U.data,S&&R.remove(S.root),S=Ft(A.handedness),R.add(S.root),S.root.rotation.x=.15}),R.addEventListener("disconnected",()=>{A=null,S&&(S.root.visible=!1)}),s.push(()=>{if(S&&A){let U=A.gamepad?.buttons;S.pose(U?.[1]?.value||0,U?.[0]?.value||0)}})}function z(){r.clear(),c=l=0,b=!1,p=u=null,P=null,x=0,n.firstElementChild.style.transform=""}addEventListener("blur",z),addEventListener("keydown",f=>{!a.live()||f.repeat||f.altKey||f.ctrlKey||f.metaKey||(r.add(f.code),f.code==="F3"&&(f.preventDefault(),a.toggleStats()),(f.code==="Escape"||f.code==="KeyM")&&a.home(),(f.code==="KeyE"||f.code==="KeyF"||f.code==="Space")&&(f.preventDefault(),a.use(f.code==="KeyF")))}),addEventListener("keyup",f=>r.delete(f.code)),i.addEventListener("pointerdown",f=>{a.live()&&(p=[f.pointerId,f.clientX,f.clientY],i.setPointerCapture(f.pointerId))}),i.addEventListener("pointermove",f=>{!p||p[0]!==f.pointerId||e.xr.isPresenting||(t.rotation.y-=(f.clientX-p[1])*.004,o.rotation.x=re(o.rotation.x-(f.clientY-p[2])*.004,-1.42,1.42),p[1]=f.clientX,p[2]=f.clientY)}),i.addEventListener("lostpointercapture",()=>{p=null});function X(f){if(f.pointerId!==u)return;let R=n.getBoundingClientRect(),S=f.clientX-R.left-R.width/2,A=f.clientY-R.top-R.height/2,U=Math.max(35,Math.hypot(S,A));c=S/U,l=A/U,n.firstElementChild.style.transform="translate("+c*33+"px,"+l*33+"px)"}n.onpointerdown=f=>{u=f.pointerId,n.setPointerCapture(u),X(f)},n.onpointermove=X,n.onlostpointercapture=()=>{u=null,c=l=0,n.firstElementChild.style.transform=""};let I=new WeakMap,T=new WeakMap;function N(f,R,S){let A=c+ +r.has("KeyD")-+r.has("KeyA"),U=l+ +r.has("KeyS")-+r.has("KeyW"),G=r.has("ShiftLeft")?4:2.35;if(f&&e.xr.isPresenting){let ce=f.getViewerPose(e.xr.getReferenceSpace());if(ce){let{position:k,orientation:xe}=ce.transform;if(rt.copy(k),Xe.copy(xe),!P){P=!0,Y.set(0,0,-1).applyQuaternion(Xe),t.rotation.y-=Math.atan2(-Y.x,-Y.z);let ke=rt.clone().applyQuaternion(t.quaternion);t.position.x-=ke.x,t.position.z-=ke.z}w.copy(rt).applyQuaternion(t.quaternion).add(t.position),h.copy(t.quaternion).multiply(Xe)}let O=0,J=!1;for(let k of f.session.inputSources){if(!k.gamepad)continue;let xe=k.gamepad,[ke,ao]=To(xe),Te=xe.buttons;k.handedness==="right"?(O=ke,J=!!Te[5]?.pressed):(A=ke,U=ao);let vt=k.handedness==="left"&&!!Te[4]?.pressed;vt&&T.get(k)===!1&&a.toggleStats(),T.set(k,vt);let xt=!!(Te[0]?.pressed||k.handedness==="right"&&Te[4]?.pressed);xt&&I.get(k)===!1&&a.use(!1),I.set(k,xt),Te[3]?.pressed&&(G=2.65)}if(J?(x||(x=R),R-x>1.15&&(a.home(),x=0)):x=0,!b&&Math.abs(O)>.66){let k=-Math.sign(O)*Math.PI/6;zo(t,w,k),h.premultiply(Xe.setFromAxisAngle(Ht,k)),b=!0}else Math.abs(O)<.32&&(b=!1);for(let k of s)k();G===2.35&&(G=1.65)}else t.rotation.y+=(+r.has("ArrowLeft")-+r.has("ArrowRight"))*S*1.87,o.rotation.x=re(o.rotation.x+(+r.has("ArrowUp")-+r.has("ArrowDown"))*S*1.27,-1.42,1.42),o.getWorldPosition(w),o.getWorldQuaternion(h);Y.set(0,0,-1).applyQuaternion(h),Y.y=0,Y.normalize();let Me=S*G/Math.max(1,Math.hypot(A,U));return{dx:(-Y.z*A-Y.x*U)*Me,dz:(Y.x*A-Y.z*U)*Me}}return{sample:N,head:w,view:h,reset:z,touch:M}}var g=e=>document.getElementById(e),Nt=g("menu"),ue=g("world"),at=g("hud"),nt=g("loading"),Qt=g("caption"),Yt=g("tip"),Ye=[{name:"\u6C34\u7597\u5BA4",x:0,s:0,yaw:0,target:15.34,offset:.31,story:"\u6C34\u58F0\u91CC\uFF0C\u6709\u4E00\u53F0\u8FD8\u5728\u54CD\u7684\u6536\u97F3\u673A\u3002",echo:"\u201C\u6211\u5728\u516C\u8DEF\u4E0A\u7B49\u4F60\u3002\u201D"},{name:"\u5C71\u95F4\u516C\u8DEF",x:0,s:0,yaw:0,target:31,offset:1.76,story:"\u6CBF\u7740\u516C\u8DEF\uFF0C\u627E\u5230\u62A4\u680F\u65C1\u7684\u7EA2\u706F\u3002",echo:"\u201C\u522B\u56DE\u5934\u3002\u98CE\u66B4\u5DF2\u7ECF\u8FC7\u6865\u4E86\u3002\u201D"},{name:"\u98CE\u66B4\u5C71\u5761",x:0,s:96,yaw:Math.PI-4*Math.PI/180,target:70,offset:-1.57,story:"\u7A7F\u8FC7\u98CE\u66B4\uFF0C\u627E\u5230\u6700\u540E\u7684\u4FE1\u53F7\u6E90\u3002",echo:"\u201C\u539F\u6765\uFF0C\u6572\u95E8\u7684\u4E00\u76F4\u662F\u6211\u3002\u201D"}],K=new D.Scene,F=new D.PerspectiveCamera(69,innerWidth/innerHeight,.025,1200),H=new D.Group;H.add(F);K.add(H,new D.HemisphereLight(14151145,5591113,1.85));var Kt=new D.DirectionalLight(16769990,1.9);Kt.position.set(4,7,1);K.add(Kt);var me=Lt(),ee=Ut(),ie=Wt();K.add(me.root,ee,ie.plane);var v,E,q,j=-1,he=0,oe=!1,ve=new Set,it=!1,de=!1,st=0,W=0,Ke=0,Oe=0,ct="",Ot=0,te=!1,Jt=0,lt=!1,ft=0,Ve=!1,Ze=!1,dt="",pt="",So="",_t=0,_e=new D.Vector3,Ne=new D.Vector3,qo=new D.Vector3,ut=[...document.querySelectorAll(".entry")],Zt=navigator.userAgent,$t=/PICO|Oculus|Quest|Wolvic|Vive|XRBrowser|Headset/i.test(Zt),mt=matchMedia("(pointer:coarse)").matches,se=mt||$t||/Android|Mobile/i.test(Zt),Ue=new URLSearchParams(location.search),Ae=Ue.has("stats"),Le="",ne=0,pe=0;function Co(){Ae=!Ae,ne=0,pe=0,g("perf").hidden=!Ae}function Do(e,t){if(!ne||e<ne){ne=e,pe=0;return}pe++;let o=e-ne;if(o<1e3)return;let a=t?v.xr.getCamera().cameras[0]?.viewport:null,s=t?a?"\u5355\u773C "+Math.round(a.z)+"\xD7"+Math.round(a.w):"\u53CC\u773C":ue.width+"\xD7"+ue.height;Le=Math.round(pe*1e3/o)+" FPS\u3000"+s,g("perf").textContent=Le,g("perf").hidden=!Ae||t,!t&&!se&&Je>21e5&&ue.width*ue.height>22e5&&(Qe=pe*1e3/o<48&&o<1600?Qe+1:0,Qe>=3&&(Je=Je>37e5?3686400:21e5,Qe=0,Be())),pe=0,ne=e}function ht(){!navigator.xr||v?.xr.isPresenting||navigator.xr.isSessionSupported("immersive-vr").then(e=>{it=e,e&&se&&(g("mode").textContent="WebXR \xB7 VR \u5C31\u7EEA",g("instructions").textContent="\u5DE6\u6447\u6746\u79FB\u52A8\u3000 \xB7\u3000 \u53F3\u6447\u6746\u8F6C\u5411\u3000 \xB7\u3000 \u6273\u673A\u4EA4\u4E92\u3000 \xB7\u3000 \u957F\u6309 B \u8FD4\u56DE"),oe&&!v.xr.isPresenting&&e&&(g("vr").hidden=!1)}).catch(()=>{})}mt&&(g("instructions").textContent="\u5DE6\u4FA7\u6447\u6746\u79FB\u52A8\u3000 \xB7\u3000 \u53F3\u4FA7\u6ED1\u52A8\u73AF\u89C6\u3000 \xB7\u3000 \u8F7B\u89E6\u4EA4\u4E92");g("mode").textContent=mt?"TOUCH \xB7 3D":"WEBXR  /  3D";ht();addEventListener("focus",ht);document.addEventListener("visibilitychange",()=>{document.hidden||(ht(),ne=0)});var Je=se?21e5:8294400,Qe=0;function Be(){if(!v||v.xr.isPresenting)return;F.aspect=innerWidth/innerHeight;let e=(j===0?81.17:75)*Math.PI/180;F.fov=2*Math.atan(Math.tan(e/2)/Math.max(1.12,F.aspect))*180/Math.PI,F.updateProjectionMatrix(),v.setPixelRatio(Math.min(devicePixelRatio,se?1.4:2.5,Math.sqrt(Je/innerWidth/innerHeight))),v.setSize(innerWidth,innerHeight,!1)}function jo(){v||(v=new D.WebGLRenderer({canvas:ue,alpha:!1,antialias:!se,powerPreference:"high-performance"}),v.xr.enabled=!0,v.xr.setReferenceSpaceType("local-floor"),v.xr.setFramebufferScaleFactor(Ue.has("native")?1:.85),E=Xt(v,H,F,{live:()=>oe,home:Fe,use:eo,toggleStats:Co}),addEventListener("resize",Be),Be(),v.xr.addEventListener("sessionend",()=>{Ze=!1,Be(),j>=0&&Fe()}))}function $e(e,t=4){ct=e,Ot=W+t}function eo(e=!1){!oe||te||(de&&!e?(te=!0,ve.add(j),ut[j].classList.add("done"),Re("Pane",.41),$e(Ye[j].echo,3.4),Jt=W+3.25):(y.beam.value=1-y.beam.value,$e(y.beam.value?"\u624B\u7535\u5DF2\u5F00\u542F":"\u624B\u7535\u5DF2\u5173\u95ED",1.25)))}function Fe(){if(j<0)return;he++,oe=!1,j=-1,te=!1,He();let e=v?.xr.getSession();e&&e.end().catch(()=>{}),v?.setAnimationLoop(null),E?.reset(),at.hidden=ue.hidden=nt.hidden=!0,Nt.hidden=!1,ve.size===3&&(g("story").textContent="\u4E09\u6BB5\u4FE1\u53F7\u5DF2\u6536\u9F50\u3002\u8033\u8FB9\u7684\u6C34\u58F0\u53C8\u54CD\u4E86\u3002"),q&&K.remove(q.group),q=null,me.root.visible=ee.visible=!1,ie.show("")}async function to(e,t){Ze=!0;let o;try{if(o=await e,he!==t){await o.end();return}if(F.position.set(0,0,0),F.rotation.set(0,0,0),E.reset(),await v.xr.setSession(o),he!==t){o.end().catch(()=>{});return}v.xr.getFoveation()!=null&&v.xr.setFoveation(Ue.has("native")?.25:.55),g("vr").hidden=!0,Ve=!1}catch{o&&o.end().catch(()=>{}),Ve=!0,F.position.set(0,j===0?1.35:1.65,0),g("vr").hidden=!1}finally{Ze=!1}}function oo(){return navigator.xr.requestSession("immersive-vr",{requiredFeatures:["local-floor"],optionalFeatures:["bounded-floor"]})}async function ro(e,t=!1){let o=++he;j=e,oe=!1,te=!1,de=!1,lt=!1,Oe=0,ne=0,pe=0,Le="",g("perf").hidden=!0,Ke=0,Ve=!1,st=W,So="",pt="",dt="",ft=0,g("error").textContent="",g("chapter").textContent="0"+(e+1)+"\u3000"+Ye[e].name,g("loadtext").textContent="\u6B63\u5728\u8FDB\u5165"+Ye[e].name,nt.hidden=!1,Nt.hidden=!0,ue.hidden=!1,at.hidden=!0,Qt.textContent="",Yt.textContent="";try{jo(),Be(),It(),He(),E.reset(),q&&K.remove(q.group),q=null,me.root.visible=ee.visible=!1;let a=Ye[e];H.position.set(a.x,0,-a.s),H.rotation.y=a.yaw,F.position.set(0,v.xr.isPresenting?0:e===0?1.35:1.65,0),F.rotation.set(0,0,0),F.quaternion.identity();let s=t&&navigator.xr&&($t||it||Ue.has("vr"))&&!v.xr.isPresenting?to(oo(),o):Promise.resolve();v.xr.isPresenting||v.setAnimationLoop(Bo);let[r]=await Promise.all([Vt(e),s,Tt(e)]);if(o!==he)return;q=r,K.add(q.group),q.rain.visible=e!==1,q.setStage(e),y.storm.value=e===2?1:0,y.flash.value=0,y.beam.value=0,K.background=new D.Color(e===1?13093570:1055260),H.position.y=q.altitude(a.s,a.x),v.xr.isPresenting||(F.rotation.x=e===0?-.010472:e===1?.045:.084);let i=a.offset+(e?q.center(a.target):0);me.root.position.set(i,q.altitude(a.target,i),-a.target),me.root.visible=!0,y.red.value.copy(me.root.position),y.red.value.y+=1.25;let n=[15.62,22,80][e],c=e?q.center(n)-.47:-1.45;ee.position.set(c,q.altitude(n,c),-n),g("vr").hidden=!navigator.xr||v.xr.isPresenting||!se&&!it,g("action").firstElementChild.textContent="\u624B\u7535",nt.hidden=!0,at.hidden=!1,oe=!0,st=W,Re(["Fan","Gale","Abyss"][e],e===2?.56:.37,!0,()=>he===o),$e(Ve?"VR \u672A\u8FDE\u63A5\uFF0C\u53EF\u70B9\u51FB\u53F3\u4E0A\u89D2\u91CD\u8BD5":a.story,4.8)}catch(a){console.error(a),Fe(),g("error").textContent="\u52A0\u8F7D\u5931\u8D25\uFF0C\u8BF7\u7528\u652F\u6301 WebGL 2 \u7684\u65B0\u7248\u6D4F\u89C8\u5668\u91CD\u8BD5\u3002"}}function Ro(e,t,o){let a=E.head,s=H.position.y;q.blocked(-a.z,a.x+e)?e=0:(H.position.x+=e,a.x+=e),q.blocked(-a.z-t,a.x)?t=0:(H.position.z+=t,a.z+=t);let r=q.altitude(-a.z,a.x);if(Number.isFinite(r)){let i=re(r-s,-o*1.95,o*1.95);H.position.y+=i,a.y+=i}Oe+=Math.hypot(e,t),Oe>.85&&(Et(!j||j===2),Oe=0)}function Ao(e){if(ie.show(e),!e)return;let t=ie.plane;t.quaternion.copy(E.view),t.position.set(0,-.48,-1.95).applyQuaternion(E.view).add(E.head)}function Bo(e,t){let o=Ke?re((e-Ke)/1e3,0,.08):0;if(Ke=e,W+=o,!oe){v.xr.isPresenting&&j!==-1&&(ie.show("\u4FE1\u53F7\u63A5\u5165\u4E2D\u2026"),ie.plane.position.set(0,1.46,-2).applyQuaternion(H.quaternion).add(H.position),ie.plane.quaternion.copy(H.quaternion),v.render(K,F));return}let{dx:a,dz:s}=E.sample(t,W,o);if(!oe)return;te||Ro(a,s,o);let r=W-st,i=E.head;Ne.set(0,0,-1).applyQuaternion(E.view),zt(i,Ne,o),y.lamp.value.copy(i),y.dir.value.copy(Ne),y.clock.value=W;let n=_e.copy(y.red.value).sub(i),c=n.length(),l=c<2.25;l!==de&&(de=l,g("action").firstElementChild.textContent=de?"\u63A5\u6536":"\u624B\u7535"),me.update(W,c);let u=ee.position.distanceTo(i);if(!lt&&r>2&&u<[12,15,12][j]&&u>3&&(ee.visible=!0,lt=!0,ft=W+1.73,ee.lookAt(i.x,ee.position.y,i.z),Re("Pane",.22)),(W>ft||u<2.45)&&(ee.visible=!1),j===2){let T=(r+6.6)%13.4;y.flash.value=T<.77?.66*Math.sin(T/.77*Math.PI):0,T>1.03&&T<1.35&&W-_t>3&&(Re("Split",.36),_t=W)}let p=v.xr.isPresenting,b=ve.size===3;Do(e,p);let P=p?"\u6273\u673A":E.touch?"\u63A5\u6536":"E",x=j===0&&-i.z<6.55&&Math.abs(i.x)<2.85,M=de?"\u6309"+P+"\u63A5\u6536\u4FE1\u53F7":W<Ot?ct:"",w=te?ct:M,h=qo.copy(Ne);h.y=0,h.normalize();let z=h.dot(_e)/Math.max(.001,c),X=z>.87?"\u2191":h.z*_e.x-h.x*_e.z>0?"\u2190":"\u2192",I=(x?"\u4ECE\u6C34\u6C60\u53F3\u4FA7\u7ED5\u884C\u3000":X+"  ")+"\u7EA2\u706F "+Math.ceil(c)+" m";if(p)Ao(Ae&&Le&&!de&&!te?Le:w||(r<10?"\u5DE6\u6447\u6746\u79FB\u52A8 \xB7 \u53F3\u6447\u6746\u8F6C\u5411 \xB7 X \u5E27\u7387 \xB7 \u957F\u6309 B \u8FD4\u56DE":x||z<.35||c<7?I:""));else{ie.show(""),dt!==w&&(Qt.textContent=w,dt=w);let T=te?"\u6B63\u5728\u63A5\u6536\u3000"+ve.size+" / 3":(E.touch?"":r<9?"WASD \u79FB\u52A8\u3000\xB7\u3000\u62D6\u52A8\u73AF\u89C6\u3000\xB7\u3000F \u624B\u7535\u3000\xB7\u3000":"E \u4EA4\u4E92\u3000\xB7\u3000F \u624B\u7535\u3000\xB7\u3000F3 \u5E27\u7387\u3000\xB7\u3000")+I;T!==pt&&(Yt.textContent=T,pt=T)}if(j===0&&yt(v,K,F,q,se),v.render(K,F),te&&W>=Jt){if(b){Fe();return}let T=(j+1)%3;for(;ve.has(T);)T=(T+1)%3;ro(T)}}ut.forEach((e,t)=>e.addEventListener("click",()=>{ve.size===3&&(ve.clear(),ut.forEach(o=>o.classList.remove("done")),g("story").textContent="\u6CBF\u7740\u7EA2\u706F\uFF0C\u627E\u56DE\u4E09\u6BB5\u5931\u843D\u7684\u4FE1\u53F7\u3002"),ro(t,se||Ue.has("vr"))}));g("back").onclick=Fe;g("action").onclick=()=>eo(!1);g("vr").onclick=async()=>{!oe||Ze||!navigator.xr||(await to(oo(),he),Ve&&$e("\u8BF7\u5141\u8BB8\u6C89\u6D78\u5F0F VR \u6743\u9650\u540E\u91CD\u8BD5"))};document.addEventListener("visibilitychange",()=>{document.hidden&&E?.reset()});
