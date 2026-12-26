import*as C from"./lib/three.module.min.js";import*as u from"./lib/three.module.min.js";import*as S from"./lib/three.module.min.js";var w={clock:{value:0},storm:{value:0},flash:{value:0},beam:{value:0},lamp:{value:new S.Vector3},dir:{value:new S.Vector3},red:{value:new S.Vector3},mist:{value:null}},ne=`
uniform float clock, storm, flash, beam, kind;
uniform sampler2D mist, skin, detail, sunAtlas;
uniform vec3 lamp, dir, red, tint;
uniform float repeatScale;
varying vec3 P,N;
varying vec2 U;
float sq(float a){return a*a;}
float sat(float a){return clamp(a,0.,1.);}
float field(vec2 p){return texture2D(mist,p).r;}
`,at=ne+`
void main(){
 P=(modelMatrix*vec4(position,1.)).xyz;
 if(kind>3.5&&kind<5.5&&P.y>1.){
   float k=min(1.,P.y*.14);float a=clock*.76+dot(P,vec3(.17,.082,.049));P+=k*vec3(sin(a)*.78,cos(a)*.62,sin(a*.84)*.29);
 }
 N=normalize(mat3(modelMatrix)*normal);
 U=uv;
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`,rt=ne+`
void main(){
 vec3 V=cameraPosition-P;
 float d=length(V);V=normalize(V);
 vec3 n=normalize(N);if(dot(n,V)<0.)n=-n;
 vec3 L=lamp-P;float l=length(L);
 float b=dot(-normalize(L),dir);
 float torch=beam*smoothstep(.864,.922,b)*(.24+.76*smoothstep(.922,.999,b))*(.27+.73*max(0.,dot(n,normalize(L))))/(.96+.054*l*l);
 float glow=1./(1.+dot(P-red,P-red)*2.);
 vec3 c;
`,Ut=rt+`
 vec3 k=vec3(.66,.92,.94);
 vec3 o=vec3(1.,.39,.11);
 vec3 light=vec3(0.,6.34,-17.36);
 vec3 D=normalize(light-P);
 vec3 albedo=texture2D(skin,U).rgb;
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
   float ring=cos(r*17.-t*6.1+bump.x*.54)*exp(-r*.71);
   bump+=normalize(w+vec2(1.34,7.82))*ring*.45;
   R=reflect(-V,normalize(vec3(bump.x*.057,1.,bump.y*.061)));
   float fres=.095+.78*pow(1.-sat(V.y),3.);
   vec2 a=(P+R*((P.z+17.33)/max(.001,-R.z))).xy;
   float refl=exp(-sq(a.x*.38)-sq((a.y-4.2)*.35));
   float drip=exp(-sq((P.x+1.34+bump.x*.36)*6.))*exp(-sq((P.z+6.)*.41));
   c=vec3(.015,.055,.055)+fres*k*(.09+.24*dirt+.13*ring+.35*refl)+k*drip*(.36+.36*ring)+k*.52*exp(-r*6.);
   c+=o*(.05+.15*bump.y)*smoothstep(.4,.9,-R.x);
   c+=k*torch*.31;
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
 c+=vec3(.81,.95,.96)*(.048+.14*dirt)*pow(sat(dot(R,normalize(vec3(.08,.84,-1.)))),32.)*step(1.5,kind);
 gl_FragColor=vec4(c,1.);
}`,Lt=ne+`
 float sampleSun(vec2 st,float x){
   vec2 r=texture2D(sunAtlas,st).rg;
   float depth=dot(r,vec2(65280.,255.))/640.-48.;
   return smoothstep(.108,.36,depth-x);
 }
`+rt.slice(ne.length)+`
 vec3 sun=normalize(vec3(.898,.276,-.344));
 vec2 tuv=vec2((-P.z-.383*P.x+30.)/176.,(P.y-.307*P.x+28.)/52.);
 vec2 dx=vec2(.54/4096.,.54/1536.);
 float sunMask=0.;
 if(tuv.x>.001&&tuv.y>.001&&tuv.x<.999&&tuv.y<.999)
 sunMask=(sampleSun(tuv+dx,P.x)+sampleSun(tuv-dx,P.x)+sampleSun(tuv+vec2(dx.x,-dx.y),P.x)+sampleSun(tuv+vec2(-dx.x,dx.y),P.x))*.25;
 vec3 albedo=texture2D(skin,U/repeatScale).rgb*tint;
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
 c*=1.-.055*storm;gl_FragColor=vec4(c,1.);
}`,Gt=ne+`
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
 gl_FragColor=vec4(bg,1.);
}`;function Et(e){return new S.ShaderMaterial({side:S.DoubleSide,transparent:!0,depthWrite:!1,uniforms:{...w,skin:{value:e.field}},vertexShader:ne+`
 void main(){
  P=position;U=uv;N=normal;
  float t=clock*.27;
  float a=dot(P,vec3(.019,.044,-.073));
  float f=(.16+.84*U.x*U.x)*(1.61+U.y*.011);
  float k=(1.-.54*storm)*U.y;
  P+=vec3(-k*.45,k*.395,-.5*cos(2.5*t+a*3.))+f*vec3(sin(t*1.17-a*.68),cos(a*.981-t*1.21),-sin(t+a));
  gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`,fragmentShader:ne+`
 void main(){
  vec3 v=normalize(P-cameraPosition);
  vec2 a=vec2((-P.z-.21*P.y)*.019,(P.x*.27+P.y*.49)*.018);
  vec3 g=texture2D(skin,a+.001*clock).rgb;
  vec3 b=texture2D(skin,a*vec2(1.6,11.6)+g.r*.14-vec2(clock*.007,0.)).rgb;
  float f=pow(sat(b.r*.63+b.g*.41),4.);
  float op=(1.-.39*storm)*(.23+.77*(1.-smoothstep(.59,1.,U.x)))*(.82+.45*g.r-.115*g.b);
  gl_FragColor=vec4(vec3(.033,.054,.061)+vec3(.11,.169,.157)*(.22*g.g+g.r*f*1.9),op);
 }`})}var Ft={Wreck:["rust",1.4,3,[.7,.64,.58]],OldGuard:["rust",1.7,3,[.77,.68,.61]],Ruin:["wall",2.6,4,[.91,.86,.79]],Rocks:["earth",2.1,5,[.78,.68,.54]],PineTree:["wood",2,6,[.13,.22,.17]],SnagTree:["wood",2,6,[.23,.22,.17]],Asphalt:["asphalt",2.61,0,[1,1,1]],Loam:["earth",4.44,1,[1.15,1,.82]],Heath:["grass",55,1,[.58,.74,.72]],Scree:["earth",2.72,3,[.71,.67,.57]],Guard:["rust",2.19,3,[.97,.84,.72]],Oxide:["rust",1.9,3,[1,.82,.71]],Mast:["wood",1.7,3,[.47,.4,.38]],Timber:["wood",1.34,3,[.76,.66,.55]],Iron:["rust",2,3,[.34,.31,.33]],Conductor:["wall",2,3,[.049,.055,.05]],Glass:["wall",3,2],Pane:["wall",3,2],Zinc:["wall",2,3,[.49,.47,.44]],Sage:["wall",2,3,[.41,.55,.47]],JetIvory:["wall",2,3,[1.35,1.28,1.24]],JetStripe:["wall",2,3,[.7,.16,.11]]},nt={GlassBright:[1,1.3,1.3],Glass:[.91,1,1],GlassDim:[.48,.7,.76],Frost:[.87,1.1,1.18],Bulb:[1.6,.81,.31],Warm:[.54,.27,.116],Dark:[.036,.046,.042]};function st(e,t,o){if(e==="Void")return Et(o);let[n,s=1,a=3,r=[1,1,1]]=t?[e,1,nt[e]?3:/Surface|Shallow/.test(e)?4:/Steel|Iron|Copper|Hoist|Boom/.test(e)?2:1,nt[e]]:Ft[e]||["wall",3.34,3];return new S.ShaderMaterial({uniforms:{...w,sunAtlas:{value:o.sun||o.mist},skin:{value:o[n]||o.mist},detail:{value:a===0?o.road:o.grass||o.mist},kind:{value:a},tint:{value:new S.Vector3(...r)},repeatScale:{value:s}},vertexShader:at,fragmentShader:t?Ut:Lt,side:S.DoubleSide})}function it(e){let t=new S.Mesh(new S.SphereGeometry(850,30,16),new S.ShaderMaterial({vertexShader:at,fragmentShader:Gt,side:S.BackSide,depthWrite:!1,uniforms:{...w,skin:{value:e.field}}}));return t.renderOrder=10,t}var ct={ward:"mist Tile Iron Plaster Steel Trim Deck Edge Enamel Sling Hoist Boom Copper",vale:"sun field meadow fir mist asphalt grass earth wall rust wood road"};var ke={},pe={},Vt=new u.TextureLoader,ze=(e,t,o)=>e+(t-e)*o,J=(e,t,o)=>Math.min(o,Math.max(t,e));function jt(e){let t=new DataView(e),o=t.getUint32(0,!0),n=JSON.parse(new TextDecoder().decode(new Uint8Array(e,4,o))),s=o+4,a=[];for(let[r,i,c,d,p]of n.groups){let v=new u.BufferGeometry,P=new Float32Array(i*3),b=new Int8Array(i*3),x=new Float32Array(2*i);for(let y=0;y<5;y++)for(let g=0;g<i;g++){let E=d[y]+p[y]*t.getUint16(s,!0);s+=2,y<3?P[g*3+y]=E:x[g*2+y-3]=E}for(let y=0;y<3;y++)for(let g=0;g<i;g++)b[g*3+y]=t.getInt8(s++);let k=i<65536?new Uint16Array(c):new Uint32Array(c);new Uint8Array(k.buffer).set(new Uint8Array(e,s,k.byteLength)),s+=k.byteLength,v.setIndex(new u.BufferAttribute(k,1)),v.setAttribute("position",new u.BufferAttribute(P,3)),v.setAttribute("normal",new u.BufferAttribute(b,3,!0)),v.setAttribute("uv",new u.BufferAttribute(x,2)),v.computeBoundingSphere(),a.push([r,v])}if(s!==e.byteLength)throw Error("mesh length");return{meta:n,geo:a}}async function Wt(e){let t=await fetch("res/"+e+".bin");if(!t.ok)throw Error("mesh "+t.status);let o=t.body.pipeThrough(new DecompressionStream("gzip"));return jt(await new Response(o).arrayBuffer())}async function It(e){let t=pe[e];t||(t=await Vt.loadAsync("res/"+e+(e==="sun"?".png":".webp")),t.wrapS=t.wrapT=u.RepeatWrapping,t.anisotropy=e==="asphalt"||e==="Deck"?4:1,t.flipY=!1,e==="sun"&&(t.minFilter=t.magFilter=u.NearestFilter,t.generateMipmaps=!1),pe[e]=t)}function Ht(e,t){let o=e*100,n=t*100,s=Math.abs(n),a=o<=654&&n>=(o<458?-191:-119)&&n<=191;return o<-158||o>1640||s>442||o>268&&o<1451&&s<257&&!a||o<196&&s>300||o>191&&o<281&&n<-157||o>126&&o<272&&n<-149&&n>-204||o>448&&o<570&&n>195&&n<347||o>454&&o<552&&n>78&&n<=195}function Kt(e,t){let o=0;if(Math.abs(t)<2.07&&e>=2.77&&e<7.16)for(let n=0;n<12;n++){let s=J((e-(n<5?2.9+.48*n:5.3+.32*(n-5))+.1)*5,0,1);o-=(n<5?.09:.15)*s*s*(3-2*s)}return o}var Qt=[[[-44,16],[21,34],[45,65],[70,107],[119,144]],[[-30,-9],[17,32],[56,100],[112,162]]];function lt(e,t,o,n){let s=e-o,a=t-n;return Math.abs(s)>8.2||Math.abs(a)>5.21?!1:a>4.42?Math.abs(s+3)>.63:Math.abs(s)>7.45||a<-4.44||Math.abs(s-.95)<.39&&a<3||s<-2.2&&Math.abs(a+1)<.38}function _t(e,t){let o=a=>{let r=(a+91)*900/271,i=Math.floor(r);return ze(e.road[i],e.road[i+1],r-i)*.001};function n(a,r){if(t)return Kt(a,r);let i=o(a),c=r-i;if(Math.abs(c)<3.72)return-.135*a+.119*(Math.max(0,a-38)+Math.log1p(Math.exp(-Math.abs(a-38)*.44))/.44)+.28*Math.sin(a*.101)+.13*Math.sin(a*.24)-.009*c*c;if(Math.abs(a-43)<8&&Math.abs(r+17.8)<5.65)return-1.77;if(Math.abs(a-49)<8&&Math.abs(r-22)<5.65)return-11.02;let d=(a+42)/.75,p=Math.floor(d),v=J(((r-i)/(1-Math.sign(r-i)*i*.01)+38)*107/76-1,0,102.999),P=Math.floor(v),b=p*104+P,x=e.ground;return ze(ze(x[b],x[b+1],v-P),ze(x[b+104],x[b+105],v-P),d-p)*.01}function s(a,r){if(t)return Ht(a,r);if(a<-28||a>139||Math.abs(r)>30)return!0;let i=r-o(a);return!(w.storm.value>.5&&(i<0?[8,28,51,89]:[22,85]).some(d=>Math.abs(a-d)<1.55))&&Math.abs(Math.abs(i)-3.2)<.36&&Qt[i>0?1:0].some(([d,p])=>a>d-.19&&a<p+.19)||lt(a,r,43,-17.8)||lt(a,r,49,22)||Math.abs(a-114)<5&&Math.abs(r+18)<4.78&&(Math.abs(a-114)>1.54||r<-19.68)?!0:a>29.9&&a<33&&Math.abs(r+14.76)<.45}return{altitude:n,blocked:s,center:o}}function Xt(e,t){let o=new u.Group;for(let n of[!0,!1]){let s=[],a=[],r=[],i=[],c=775,d=()=>(c=Math.imul(c,1664525)+1013904223>>>0)/4294967296;for(let P of n?["Pine","Fir","Snag"]:["Bentgrass0","Bentgrass1","Bentgrass2","Vetch"]){let b=e[P];for(let x=0;x<b.length;x+=5){let k=b[x]*.01,y=b[x+1]*.01,g=b[x+2]*.01,E=b[x+3]*.01,te=b[x+4]*Math.PI/180;if(n&&Math.abs(k)<32&&t[P+"Tree"]){let V=t[P+"Tree"].clone();V.position.set(k,y,g),V.rotation.y=-te,V.scale.setScalar(E),o.add(V);continue}let W=P==="Vetch"||P==="Snag"?3:Math.floor(d()*3),T=.61+d()*.58,de=n?0:Math.floor(W/2)*.5,l=n?W*.25:W%2*.5,D=n?.25:.5,z=n?1:.5,A=n?E*3:E*(W===3?.71:.97),U=E*(n?12:W===3?.81:1.11);for(let V=0;V<2;V++){let he=te+V*Math.PI*.5,oe=A*Math.cos(he),K=A*Math.sin(he),Q=s.length/3,M=y-(n?.33:.165)*E;s.push(k-oe,M,g-K,k+oe,M,g+K,k+oe,M+U,g+K,k-oe,M+U,g-K),r.push(l,de+z,l+D,de+z,l+D,de,l,de);for(let ue of[0,0,1,1])a.push(T,ue,n?1:0);i.push(Q,Q+1,Q+2,Q,Q+2,Q+3)}}}let p=new u.BufferGeometry;p.setAttribute("position",new u.Float32BufferAttribute(s,3)),p.setAttribute("color",new u.Float32BufferAttribute(a,3)),p.setAttribute("uv",new u.Float32BufferAttribute(r,2)),p.setIndex(i);let v=new u.ShaderMaterial({uniforms:{...w,sheet:{value:pe[n?"fir":"meadow"]}},vertexColors:!0,side:u.DoubleSide,vertexShader:`
  uniform float clock,storm;varying vec3 C;varying float d;varying vec2 tc;varying vec3 wp;
  void main(){vec3 p=position;float w=sin(p.x*.47+p.z*.19+clock*3.)+.42*sin(p.z*1.68+clock*4.4);p.x-=color.g*((.041+.23*storm)*(.55+.65*w)+storm*.26*color.b);C=color;wp=p;d=length(p-cameraPosition);tc=uv;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,fragmentShader:`varying vec3 C;varying float d;varying vec2 tc;varying vec3 wp;uniform float storm,flash;uniform sampler2D sheet,mist;uniform float clock;
  void main(){vec4 tap=texture2D(sheet,tc,-.46);
    float cutoff=mix(.39,.18,smoothstep(2.,23.,d));if(tap.a<cutoff)discard;
    vec3 fog=mix(vec3(.65,.68,.69),vec3(.149,.179,.19),storm)+flash*.28;
    vec3 base=tap.rgb*mix(vec3(.78,.74,.66),vec3(.167,.23,.293),storm)*C.r*(.67+.43*C.g)*(1.+flash);
    vec3 mid=mix(cameraPosition,wp,.42);
    float blown=texture2D(mist,vec2(mid.x-mid.y*.48,mid.y+mid.z*.064)*vec2(.03,.16)+vec2(clock*.069,clock*.011)).r;
    vec3 haze=vec3(.074,.083,.098)*storm*(.32+.68*blown)*smoothstep(2.,39.,d);
    gl_FragColor=vec4(mix(fog,base,exp(-d*mix(.00162,.032,storm)))+haze,1.);}`});o.add(new u.Mesh(p,v))}return o}function Ot(e){let t=e?520:1900,o=[];for(let r=0;r<t;r++){let i=Math.random(),c=Math.random(),d=Math.random();o.push(i,c,d,0,i,c,d,1)}let n=new u.BufferGeometry;n.setAttribute("position",new u.Float32BufferAttribute(o,4));let s=new u.ShaderMaterial({uniforms:w,transparent:!0,depthWrite:!1,blending:u.AdditiveBlending,vertexShader:`
 uniform float clock;varying float f;
 void main(){vec3 p=position;float e=mod(float(gl_VertexID),2.);
 `+(e?`
 float q=fract(clock*.81+p.y);
 float a=p.x*6.283;
 float r=p.z*(.032+.044*q);
 vec3 pos=vec3(-1.34+r*cos(a),3.85-4.16*q*q-.053*e,-7.82+r*sin(a));f=.06+.38*pow(p.z,4.);
 if(p.x<.2){pos=vec3(-1.34+.24*q*cos(a*5.),-.31+.62*q*(1.-q)*p.z-.041*e,-7.82+.24*q*sin(a*5.));f=.21;}
 `:`
 vec3 pos=cameraPosition+mod((p-.5)*vec3(22.,9.,22.)+vec3(-5.,-8.,.6)*clock,vec3(22.,9.,22.))-vec3(11.,4.5,11.);
 f=.035+.11*p.z;pos+=vec3(-.108,-.177,.02)*e;
 `)+`
 gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);}`,fragmentShader:"varying float f;void main(){gl_FragColor=vec4(.69,.86,.88,f);}"}),a=new u.LineSegments(n,s);return a.frustumCulled=!1,a}async function Nt(e){let t=e==="ward",[{meta:o,geo:n}]=await Promise.all([Wt(e),...ct[e].split(" ").map(It)]),s=new u.Group,a={};w.mist.value=pe.mist;for(let[i,c]of n){let d=new u.Mesh(c,st(i,t,pe));d.name=i,i.endsWith("Tree")?a[i]=d:s.add(d)}let r=Ot(t);return s.add(r),t||s.add(it(pe),Xt(o,a)),{group:s,rain:r,..._t(o,t),setStage(i){for(let c of s.children)c.name&&(["Ruin","Wreck","Rocks"].includes(c.name)&&(c.visible=i===2),["OldGuard","JetIvory","JetStripe"].includes(c.name)&&(c.visible=i===1))}}}async function ft(e){let t=e?"vale":"ward";return ke[t]||(ke[t]=Nt(t).catch(o=>{throw delete ke[t],o})),await ke[t]}import*as Z from"./lib/three.module.min.js";import*as f from"./lib/three.module.min.js";var xe=new f.MeshStandardMaterial({color:3883068,roughness:.68}),Te=new f.MeshStandardMaterial({color:1777696}),Yt=new f.MeshStandardMaterial({color:14406839}),qe=e=>new f.MeshBasicMaterial({color:e});function _(e,t,o,n,s,a){let r=new f.Mesh(t,o);return r.position.set(n,s,a),e.add(r),r}var I=(e,t,o,n,s,a,r,i)=>_(e,new f.BoxGeometry(a,r,i),t,o,n,s);function dt(){let e=new f.Group;I(e,xe,0,.045,0,.41,.09,.37),I(e,Te,0,.48,0,.081,.88,.081),I(e,xe,0,.94,0,.29,.39,.21),I(e,Te,0,.983,.11,.245,.22,.018),I(e,qe(15255953),0,1.04,.121,.19,.05,.01);for(let r=-2;r<3;r++)I(e,xe,0,.925+r*.016,.125,.18,.007,.01);for(let r of[-1,1])I(e,Te,.16*r,1.01,0,.023,.68,.026);_(e,new f.CylinderGeometry(.123,.126,.07,14),xe,0,1.15,0);let t=_(e,new f.CylinderGeometry(.089,.098,.16,16),qe(16725266),0,1.254,0);_(e,new f.CylinderGeometry(.102,.102,.026,16),Te,0,1.346,0);let o=document.createElement("canvas");o.width=o.height=128;let n=o.getContext("2d"),s=n.createRadialGradient(64,64,0,64,64,64);for(let[r,i]of[[0,1],[.06,.87],[.18,.4],[.44,.12],[1,0]])s.addColorStop(r,"rgba(255,42,13,"+i+")");n.fillStyle=s,n.fillRect(0,0,128,128);let a=new f.Sprite(new f.SpriteMaterial({map:new f.CanvasTexture(o),blending:f.AdditiveBlending,depthWrite:!1}));return a.position.y=1.26,e.add(a),{root:e,update(r,i){let c=.7+.28*Math.sin(r*4);a.scale.setScalar((1.28+Math.min(3,i*.092))*c),t.material.color.setRGB(1.5*c,.072*c,.019),e.rotation.y=Math.atan2(w.lamp.value.x-e.position.x,w.lamp.value.z-e.position.z)}}}function ut(e){let t=new f.Group,o=[],n=new f.MeshStandardMaterial({color:3489081,roughness:.94}),s=new f.MeshStandardMaterial({color:2106402,roughness:.72}),a=e==="right"?1:-1,r=(i,c,d,p,v,P,b,x)=>{let k=_(i,new f.SphereGeometry(1,9,7),c,d,p,v);return k.scale.set(P,b,x),k};r(t,n,0,0,0,.047,.027,.06),r(t,s,0,5e-4,.057,.038,.025,.043),I(t,s,0,0,.061,.083,.053,.031),I(t,xe,0,.029,.061,.05,.006,.027),I(t,qe(14969401),0,.033,.061,.028,.002,.006);for(let i=0;i<4;i++){let c=new f.Group;c.position.set(a*(i-1.5)*.021,0,-.037+Math.abs(i-1)*.005),t.add(c);let d=[.041,.046,.042,.032][i];r(c,n,0,0,-d*.42,.011,.012,d*.64);let p=r(c,s,0,-.012,-d-.012,.0105,.011,d*.55);p.rotation.x=-.72,o.push(c)}return r(t,s,-a*.045,-.005,-.02,.015,.018,.038).rotation.y=a*.62,t.rotation.order="YXZ",{root:t,pose(i,c){o.forEach((d,p)=>{d.rotation.x=-.16-1.31*(p?i:c)-p*.062})}}}function pt(){let e=new f.Group,t=qe(593422);_(e,new f.CylinderGeometry(.15,.34,1.49,9),t,0,.76,0),_(e,new f.SphereGeometry(.147,10,9),t,.026,1.61,0).scale.y=1.23;for(let o of[-1,1])_(e,new f.CylinderGeometry(.068,.046,1.1,6),t,o*.203,.928,0).rotation.z=o*.094,_(e,new f.SphereGeometry(.009,6,4),Yt,o*.046+.03,1.614,.128);return e}function ht(){let e=document.createElement("canvas");e.width=1024,e.height=144;let t=e.getContext("2d"),o=new f.CanvasTexture(e);o.colorSpace=f.SRGBColorSpace;let n=new f.Mesh(new f.PlaneGeometry(1.74,.245),new f.MeshBasicMaterial({map:o,transparent:!0,depthTest:!1,depthWrite:!1,side:f.DoubleSide}));n.renderOrder=100,n.visible=!1;let s;return{plane:n,show(a){if(s===a)return;s=a,n.visible=!!a,t.clearRect(0,0,e.width,e.height),t.font='42px "Microsoft YaHei",sans-serif',t.textAlign="center";let r=Math.min(1020,t.measureText(a).width+76);t.fillStyle="rgba(3,9,9,.74)",t.fillRect(512-r/2,22,r,100),t.fillStyle="#f6f2e9",t.fillText(a,512,88,975),o.needsUpdate=!0}}}var Ve={},R,Se;function mt(){try{R??(R=new AudioContext),R.state!=="running"&&R.resume().catch(()=>{})}catch{}}function Ce(){Se&&(Se.stop(),Se=null)}async function ge(e,t=.33,o=!1,n=()=>!0){if(R)try{let a=await(Ve[e]??(Ve[e]=fetch("res/"+e+".wav").then(c=>c.arrayBuffer()).then(c=>R.decodeAudioData(c))));if(!n())return;let r=R.createBufferSource(),i=R.createGain();r.buffer=a,i.gain.value=t,r.loop=o,o&&(Ce(),Se=r),r.connect(i).connect(R.destination),r.start()}catch{}}function vt(e){if(!R)return;let t=R.createBuffer(1,Math.floor(.17*R.sampleRate),R.sampleRate),o=t.getChannelData(0);for(let a=0;a<o.length;a++)o[a]=(Math.random()-.5)*.42*(1-a/o.length)**3;let n=R.createBiquadFilter(),s=R.createBufferSource();s.buffer=t,n.frequency.value=e?1310:560,s.connect(n).connect(R.destination),s.start()}var gt=new Z.Vector3(0,1,0),H=new Z.Vector3,je=new Z.Vector3,De=new Z.Quaternion,xt=e=>Math.abs(e)>.165?Math.sign(e)*(Math.abs(e)-.165)/.835:0;function Jt(e){let t=e?.axes||[],o=t.length>=4?2:0;return[xt(t[o]||0),xt(t[o+1]||0)]}function Zt(e,t,o){let n=t.clone().sub(e.position);e.rotation.y+=o,e.position.add(n).sub(n.applyAxisAngle(gt,o))}function wt(e,t,o,n){let s=[],a=new Set,r=e.domElement,i=document.querySelector("#pad"),c=0,d=0,p,v,P=!1,b=null,x=0,k=matchMedia("(pointer:coarse)").matches;k&&document.querySelector("#hud").classList.add("touch");let y=new Z.Vector3,g=new Z.Quaternion;for(let l=0;l<2;l++){let D=e.xr.getControllerGrip(l);t.add(D);let z,A;D.addEventListener("connected",U=>{A=U.data,z&&D.remove(z.root),z=ut(A.handedness),D.add(z.root),z.root.rotation.x=.15}),D.addEventListener("disconnected",()=>{A=null,z&&(z.root.visible=!1)}),s.push(()=>{if(z&&A){let U=A.gamepad?.buttons;z.pose(U?.[1]?.value||0,U?.[0]?.value||0)}})}function E(){a.clear(),c=d=0,P=!1,v=p=null,b=null,x=0,i.firstElementChild.style.transform=""}addEventListener("blur",E),addEventListener("keydown",l=>{!n.live()||l.repeat||l.altKey||l.ctrlKey||l.metaKey||(a.add(l.code),l.code==="F3"&&(l.preventDefault(),n.toggleStats()),(l.code==="Escape"||l.code==="KeyM")&&n.home(),(l.code==="KeyE"||l.code==="KeyF"||l.code==="Space")&&(l.preventDefault(),n.use(l.code==="KeyF")))}),addEventListener("keyup",l=>a.delete(l.code)),r.addEventListener("pointerdown",l=>{n.live()&&(v=[l.pointerId,l.clientX,l.clientY],r.setPointerCapture(l.pointerId))}),r.addEventListener("pointermove",l=>{!v||v[0]!==l.pointerId||e.xr.isPresenting||(t.rotation.y-=(l.clientX-v[1])*.004,o.rotation.x=J(o.rotation.x-(l.clientY-v[2])*.004,-1.42,1.42),v[1]=l.clientX,v[2]=l.clientY)}),r.addEventListener("lostpointercapture",()=>{v=null});function te(l){if(l.pointerId!==p)return;let D=i.getBoundingClientRect(),z=l.clientX-D.left-D.width/2,A=l.clientY-D.top-D.height/2,U=Math.max(35,Math.hypot(z,A));c=z/U,d=A/U,i.firstElementChild.style.transform="translate("+c*33+"px,"+d*33+"px)"}i.onpointerdown=l=>{p=l.pointerId,i.setPointerCapture(p),te(l)},i.onpointermove=te,i.onlostpointercapture=()=>{p=null,c=d=0,i.firstElementChild.style.transform=""};let W=new WeakMap,T=new WeakMap;function de(l,D,z){let A=c+ +a.has("KeyD")-+a.has("KeyA"),U=d+ +a.has("KeyS")-+a.has("KeyW"),V=a.has("ShiftLeft")?4:2.35;if(l&&e.xr.isPresenting){let oe=l.getViewerPose(e.xr.getReferenceSpace());if(oe){let{position:M,orientation:ue}=oe.transform;if(je.copy(M),De.copy(ue),!b){b=!0,H.set(0,0,-1).applyQuaternion(De),t.rotation.y-=Math.atan2(-H.x,-H.z);let me=je.clone().applyQuaternion(t.quaternion);t.position.x-=me.x,t.position.z-=me.z}y.copy(je).applyQuaternion(t.quaternion).add(t.position),g.copy(t.quaternion).multiply(De)}let K=0,Q=!1;for(let M of l.session.inputSources){if(!M.gamepad)continue;let ue=M.gamepad,[me,Bt]=Jt(ue),ve=ue.buttons;M.handedness==="right"?(K=me,Q=!!ve[5]?.pressed):(A=me,U=Bt);let tt=M.handedness==="left"&&!!ve[4]?.pressed;tt&&T.get(M)===!1&&n.toggleStats(),T.set(M,tt);let ot=!!(ve[0]?.pressed||M.handedness==="right"&&ve[4]?.pressed);ot&&W.get(M)===!1&&n.use(!1),W.set(M,ot),ve[3]?.pressed&&(V=2.65)}if(Q?(x||(x=D),D-x>1.15&&(n.home(),x=0)):x=0,!P&&Math.abs(K)>.66){let M=-Math.sign(K)*Math.PI/6;Zt(t,y,M),g.premultiply(De.setFromAxisAngle(gt,M)),P=!0}else Math.abs(K)<.32&&(P=!1);for(let M of s)M();V===2.35&&(V=1.65)}else t.rotation.y+=(+a.has("ArrowLeft")-+a.has("ArrowRight"))*z*1.87,o.rotation.x=J(o.rotation.x+(+a.has("ArrowUp")-+a.has("ArrowDown"))*z*1.27,-1.42,1.42),o.getWorldPosition(y),o.getWorldQuaternion(g);H.set(0,0,-1).applyQuaternion(g),H.y=0,H.normalize();let he=z*V/Math.max(1,Math.hypot(A,U));return{dx:(-H.z*A-H.x*U)*he,dz:(H.x*A-H.z*U)*he}}return{sample:de,head:y,view:g,reset:E,touch:k}}var h=e=>document.getElementById(e),bt=h("menu"),se=h("world"),Ie=h("hud"),He=h("loading"),Pt=h("caption"),Mt=h("tip"),Be=[{name:"\u6C34\u7597\u5BA4",x:0,s:0,yaw:0,target:15.34,offset:.31,story:"\u6C34\u58F0\u91CC\uFF0C\u6709\u4E00\u53F0\u8FD8\u5728\u54CD\u7684\u6536\u97F3\u673A\u3002",echo:"\u201C\u6211\u5728\u516C\u8DEF\u4E0A\u7B49\u4F60\u3002\u201D"},{name:"\u5C71\u95F4\u516C\u8DEF",x:0,s:0,yaw:0,target:31,offset:1.76,story:"\u6CBF\u7740\u516C\u8DEF\uFF0C\u627E\u5230\u62A4\u680F\u65C1\u7684\u7EA2\u706F\u3002",echo:"\u201C\u522B\u56DE\u5934\u3002\u98CE\u66B4\u5DF2\u7ECF\u8FC7\u6865\u4E86\u3002\u201D"},{name:"\u98CE\u66B4\u5C71\u5761",x:0,s:96,yaw:Math.PI-4*Math.PI/180,target:70,offset:-1.57,story:"\u7A7F\u8FC7\u98CE\u66B4\uFF0C\u627E\u5230\u6700\u540E\u7684\u4FE1\u53F7\u6E90\u3002",echo:"\u201C\u539F\u6765\uFF0C\u6572\u95E8\u7684\u4E00\u76F4\u662F\u6211\u3002\u201D"}],N=new C.Scene,G=new C.PerspectiveCamera(69,innerWidth/innerHeight,.025,1200),j=new C.Group;j.add(G);N.add(j,new C.HemisphereLight(14151145,5591113,1.85));var kt=new C.DirectionalLight(16769990,1.9);kt.position.set(4,7,1);N.add(kt);var ie=dt(),X=pt(),ee=ht();N.add(ie.root,X,ee.plane);var m,F,q,B=-1,ce=0,Y=!1,le=new Set,Ke=!1,ae=!1,Qe=0,L=0,Ue=0,Le=0,_e="",zt=0,O=!1,Tt=0,Xe=!1,Oe=0,be=!1,Ee=!1,Ne="",Ye="",$t="",yt=0,Ae=new C.Vector3,We=new C.Vector3,eo=new C.Vector3,Je=[...document.querySelectorAll(".entry")],St=navigator.userAgent,qt=/PICO|Oculus|Quest|Wolvic|Vive|XRBrowser|Headset/i.test(St),Ze=matchMedia("(pointer:coarse)").matches,fe=Ze||qt||/Android|Mobile/i.test(St),$e=new URLSearchParams(location.search),we=$e.has("stats"),Pe="",$=0,re=0;function to(){we=!we,$=0,re=0,h("perf").hidden=!we}function oo(e,t){if(!$||e<$){$=e,re=0;return}re++;let o=e-$;if(o<1e3)return;let n=t?m.xr.getCamera().cameras[0]?.viewport:null,s=t?n?"\u5355\u773C "+Math.round(n.z)+"\xD7"+Math.round(n.w):"\u53CC\u773C":se.width+"\xD7"+se.height;Pe=Math.round(re*1e3/o)+" FPS\u3000"+s,h("perf").textContent=Pe,h("perf").hidden=!we||t,!t&&!fe&&Ge>21e5&&se.width*se.height>22e5&&(Re=re*1e3/o<48&&o<1600?Re+1:0,Re>=3&&(Ge=Ge>37e5?3686400:21e5,Re=0,ye())),re=0,$=e}function et(){!navigator.xr||m?.xr.isPresenting||navigator.xr.isSessionSupported("immersive-vr").then(e=>{Ke=e,e&&fe&&(h("mode").textContent="WebXR \xB7 VR \u5C31\u7EEA",h("instructions").textContent="\u5DE6\u6447\u6746\u79FB\u52A8\u3000 \xB7\u3000 \u53F3\u6447\u6746\u8F6C\u5411\u3000 \xB7\u3000 \u6273\u673A\u4EA4\u4E92\u3000 \xB7\u3000 \u957F\u6309 B \u8FD4\u56DE"),Y&&!m.xr.isPresenting&&e&&(h("vr").hidden=!1)}).catch(()=>{})}Ze&&(h("instructions").textContent="\u5DE6\u4FA7\u6447\u6746\u79FB\u52A8\u3000 \xB7\u3000 \u53F3\u4FA7\u6ED1\u52A8\u73AF\u89C6\u3000 \xB7\u3000 \u8F7B\u89E6\u4EA4\u4E92");h("mode").textContent=Ze?"TOUCH \xB7 3D":"WEBXR  /  3D";et();addEventListener("focus",et);document.addEventListener("visibilitychange",()=>{document.hidden||(et(),$=0)});var Ge=fe?21e5:8294400,Re=0;function ye(){if(!m||m.xr.isPresenting)return;G.aspect=innerWidth/innerHeight;let e=(B===0?81.17:75)*Math.PI/180;G.fov=2*Math.atan(Math.tan(e/2)/Math.max(1.12,G.aspect))*180/Math.PI,G.updateProjectionMatrix(),m.setPixelRatio(Math.min(devicePixelRatio,fe?1.4:2.5,Math.sqrt(Ge/innerWidth/innerHeight))),m.setSize(innerWidth,innerHeight,!1)}function no(){m||(m=new C.WebGLRenderer({canvas:se,alpha:!1,antialias:!fe,powerPreference:"high-performance"}),m.xr.enabled=!0,m.xr.setReferenceSpaceType("local-floor"),m.xr.setFramebufferScaleFactor(.85),F=wt(m,j,G,{live:()=>Y,home:Me,use:Ct,toggleStats:to}),addEventListener("resize",ye),ye(),m.xr.addEventListener("sessionend",()=>{Ee=!1,ye(),B>=0&&Me()}))}function Fe(e,t=4){_e=e,zt=L+t}function Ct(e=!1){!Y||O||(ae&&!e?(O=!0,le.add(B),Je[B].classList.add("done"),ge("Pane",.41),Fe(Be[B].echo,3.4),Tt=L+3.25):(w.beam.value=1-w.beam.value,Fe(w.beam.value?"\u624B\u7535\u5DF2\u5F00\u542F":"\u624B\u7535\u5DF2\u5173\u95ED",1.25)))}function Me(){if(B<0)return;ce++,Y=!1,B=-1,O=!1,Ce();let e=m?.xr.getSession();e&&e.end().catch(()=>{}),m?.setAnimationLoop(null),F?.reset(),Ie.hidden=se.hidden=He.hidden=!0,bt.hidden=!1,le.size===3&&(h("story").textContent="\u4E09\u6BB5\u4FE1\u53F7\u5DF2\u6536\u9F50\u3002\u8033\u8FB9\u7684\u6C34\u58F0\u53C8\u54CD\u4E86\u3002"),q&&N.remove(q.group),q=null,ie.root.visible=X.visible=!1,ee.show("")}async function Dt(e,t){Ee=!0;let o;try{if(o=await e,ce!==t){await o.end();return}if(G.position.set(0,0,0),G.rotation.set(0,0,0),F.reset(),await m.xr.setSession(o),ce!==t){o.end().catch(()=>{});return}m.xr.getFoveation()!=null&&m.xr.setFoveation(.55),h("vr").hidden=!0,be=!1}catch{o&&o.end().catch(()=>{}),be=!0,G.position.set(0,B===0?1.35:1.65,0),h("vr").hidden=!1}finally{Ee=!1}}function At(){return navigator.xr.requestSession("immersive-vr",{requiredFeatures:["local-floor"],optionalFeatures:["bounded-floor"]})}async function Rt(e,t=!1){let o=++ce;B=e,Y=!1,O=!1,ae=!1,Xe=!1,Le=0,$=0,re=0,Pe="",h("perf").hidden=!0,Ue=0,be=!1,Qe=L,$t="",Ye="",Ne="",Oe=0,h("error").textContent="",h("chapter").textContent="0"+(e+1)+"\u3000"+Be[e].name,h("loadtext").textContent="\u6B63\u5728\u8FDB\u5165"+Be[e].name,He.hidden=!1,bt.hidden=!0,se.hidden=!1,Ie.hidden=!0,Pt.textContent="",Mt.textContent="";try{no(),ye(),mt(),Ce(),F.reset(),q&&N.remove(q.group),q=null,ie.root.visible=X.visible=!1;let n=Be[e];j.position.set(n.x,0,-n.s),j.rotation.y=n.yaw,G.position.set(0,m.xr.isPresenting?0:e===0?1.35:1.65,0),G.rotation.set(0,0,0),G.quaternion.identity();let s=t&&navigator.xr&&(qt||Ke||$e.has("vr"))&&!m.xr.isPresenting?Dt(At(),o):Promise.resolve();m.xr.isPresenting||m.setAnimationLoop(so);let[a]=await Promise.all([ft(e),s]);if(o!==ce)return;q=a,N.add(q.group),q.rain.visible=e!==1,q.setStage(e),w.storm.value=e===2?1:0,w.flash.value=0,w.beam.value=0,N.background=new C.Color(e===1?13093570:1055260),j.position.y=q.altitude(n.s,n.x),m.xr.isPresenting||(G.rotation.x=e===0?-.010472:e===1?.045:.084);let r=n.offset+(e?q.center(n.target):0);ie.root.position.set(r,q.altitude(n.target,r),-n.target),ie.root.visible=!0,w.red.value.copy(ie.root.position),w.red.value.y+=1.25;let i=[15.62,22,80][e],c=e?q.center(i)-.47:-1.45;X.position.set(c,q.altitude(i,c),-i),h("vr").hidden=!navigator.xr||m.xr.isPresenting||!fe&&!Ke,h("action").firstElementChild.textContent="\u624B\u7535",He.hidden=!0,Ie.hidden=!1,Y=!0,Qe=L,ge(["Fan","Gale","Abyss"][e],e===2?.56:.37,!0,()=>ce===o),Fe(be?"VR \u672A\u8FDE\u63A5\uFF0C\u53EF\u70B9\u51FB\u53F3\u4E0A\u89D2\u91CD\u8BD5":n.story,4.8)}catch(n){console.error(n),Me(),h("error").textContent="\u52A0\u8F7D\u5931\u8D25\uFF0C\u8BF7\u7528\u652F\u6301 WebGL 2 \u7684\u65B0\u7248\u6D4F\u89C8\u5668\u91CD\u8BD5\u3002"}}function ao(e,t,o){let n=F.head,s=j.position.y;q.blocked(-n.z,n.x+e)?e=0:(j.position.x+=e,n.x+=e),q.blocked(-n.z-t,n.x)?t=0:(j.position.z+=t,n.z+=t);let a=q.altitude(-n.z,n.x);if(Number.isFinite(a)){let r=J(a-s,-o*1.95,o*1.95);j.position.y+=r,n.y+=r}Le+=Math.hypot(e,t),Le>.85&&(vt(!B||B===2),Le=0)}function ro(e){if(ee.show(e),!e)return;let t=ee.plane;t.quaternion.copy(F.view),t.position.set(0,-.48,-1.95).applyQuaternion(F.view).add(F.head)}function so(e,t){let o=Ue?J((e-Ue)/1e3,0,.08):0;if(Ue=e,L+=o,!Y){m.xr.isPresenting&&B!==-1&&(ee.show("\u4FE1\u53F7\u63A5\u5165\u4E2D\u2026"),ee.plane.position.set(0,1.46,-2).applyQuaternion(j.quaternion).add(j.position),ee.plane.quaternion.copy(j.quaternion),m.render(N,G));return}let{dx:n,dz:s}=F.sample(t,L,o);if(!Y)return;O||ao(n,s,o);let a=L-Qe,r=F.head;We.set(0,0,-1).applyQuaternion(F.view),w.lamp.value.copy(r),w.dir.value.copy(We),w.clock.value=L;let i=Ae.copy(w.red.value).sub(r),c=i.length(),d=c<2.25;d!==ae&&(ae=d,h("action").firstElementChild.textContent=ae?"\u63A5\u6536":"\u624B\u7535"),ie.update(L,c);let p=X.position.distanceTo(r);if(!Xe&&a>2&&p<[12,15,12][B]&&p>3&&(X.visible=!0,Xe=!0,Oe=L+1.73,X.lookAt(r.x,X.position.y,r.z),ge("Pane",.22)),(L>Oe||p<2.45)&&(X.visible=!1),B===2){let T=(a+6.6)%13.4;w.flash.value=T<.77?.66*Math.sin(T/.77*Math.PI):0,T>1.03&&T<1.35&&L-yt>3&&(ge("Split",.36),yt=L)}let v=m.xr.isPresenting,P=le.size===3;oo(e,v);let b=v?"\u6273\u673A":F.touch?"\u63A5\u6536":"E",x=B===0&&-r.z<6.55&&Math.abs(r.x)<2.85,k=ae?"\u6309"+b+"\u63A5\u6536\u4FE1\u53F7":L<zt?_e:"",y=O?_e:k,g=eo.copy(We);g.y=0,g.normalize();let E=g.dot(Ae)/Math.max(.001,c),te=E>.87?"\u2191":g.z*Ae.x-g.x*Ae.z>0?"\u2190":"\u2192",W=(x?"\u4ECE\u6C34\u6C60\u53F3\u4FA7\u7ED5\u884C\u3000":te+"  ")+"\u7EA2\u706F "+Math.ceil(c)+" m";if(v)ro(we&&Pe&&!ae&&!O?Pe:y||(a<10?"\u5DE6\u6447\u6746\u79FB\u52A8 \xB7 \u53F3\u6447\u6746\u8F6C\u5411 \xB7 X \u5E27\u7387 \xB7 \u957F\u6309 B \u8FD4\u56DE":x||E<.35||c<7?W:""));else{ee.show(""),Ne!==y&&(Pt.textContent=y,Ne=y);let T=O?"\u6B63\u5728\u63A5\u6536\u3000"+le.size+" / 3":(F.touch?"":a<9?"WASD \u79FB\u52A8\u3000\xB7\u3000\u62D6\u52A8\u73AF\u89C6\u3000\xB7\u3000F \u624B\u7535\u3000\xB7\u3000":"E \u4EA4\u4E92\u3000\xB7\u3000F \u624B\u7535\u3000\xB7\u3000F3 \u5E27\u7387\u3000\xB7\u3000")+W;T!==Ye&&(Mt.textContent=T,Ye=T)}if(m.render(N,G),O&&L>=Tt){if(P){Me();return}let T=(B+1)%3;for(;le.has(T);)T=(T+1)%3;Rt(T)}}Je.forEach((e,t)=>e.addEventListener("click",()=>{le.size===3&&(le.clear(),Je.forEach(o=>o.classList.remove("done")),h("story").textContent="\u6CBF\u7740\u7EA2\u706F\uFF0C\u627E\u56DE\u4E09\u6BB5\u5931\u843D\u7684\u4FE1\u53F7\u3002"),Rt(t,fe||$e.has("vr"))}));h("back").onclick=Me;h("action").onclick=()=>Ct(!1);h("vr").onclick=async()=>{!Y||Ee||!navigator.xr||(await Dt(At(),ce),be&&Fe("\u8BF7\u5141\u8BB8\u6C89\u6D78\u5F0F VR \u6743\u9650\u540E\u91CD\u8BD5"))};document.addEventListener("visibilitychange",()=>{document.hidden&&F?.reset()});
