import * as T from 'three';

export function classify(f={}) {
  const code=String(f.aircraft_code||'').trim().toUpperCase();
  const model=String(f.aircraft_model||'');
  if (/^(H1(20|25|30|35|45|55|60|75)|EC(20|25|30|35|45|55|75)|AS(32|50|55|65)|R22|R44|R66|B(06|12|14|22|30|407|412|429|505)|B0(5|6)|B4(07|12|29)|S(61|64|70|76|92)|A(109|119|139|169|189)|AW[0-9]{2}|UH1|H47|H60|AH64|MD52|MD60|EXPL|LYNX|GZEL|MI8|MI17|HELI)$/.test(code) ||
      /helicopter|rotorcraft|eurocopter|agusta|robinson|chinook|apache|black hawk|sikorsky|bell [24]|airbus h1|EC[ -]?1[2345]5/i.test(model)) return 'heli';
  if (/^(F(14|15|16|18|22|35)|EUFI|TYPH|RFAL|TOR|HAWK|GRIP|SU[0-9]{2})$/.test(code)||/typhoon|fighter|rafale|gripen/i.test(model)) return 'fighter';
  if (/^(C(25.|5..|6..|7..)|LJ..|GLF.|G[56]..|E(50|55)[A-Z0-9]|FA..|CL(30|35|60)|PC24|HDJT)$/.test(code)||/citation|gulfstream|learjet|falcon|phenom/i.test(model)) return 'business';
  if (/^(C1..|C2[01].|SR2.|PA..|P28.|DA..|PC12|BE..|DR40)$/.test(code)||/cessna 1|piper|cirrus|diamond da/i.test(model)) return 'light';
  if (/^(A(2|3)\w\w|B7\w\w|E1\w\w|CRJ.|DH8.|AT[47].)$/.test(code)||/boeing 7|airbus a3/i.test(model)) return 'liner';
  return 'plane';
}

// Local coordinates: x starboard, y up, nose towards negative z.
function shape(kind) {
  const lines=[];
  const path=(...v)=>{for(let i=1;i<v.length;i++) lines.push(...v[i-1],...v[i])};
  const h=kind==='heli', b=h ? .19 : .085;
  for(const side of [-1,1]){
    const p=(x,z,y=0)=>[side*x,y,z];
    path(p(0,-.54),p(b,-.32),p(b,h ? -.03 : .19),p(.025,.45),p(0,.5));
    path(p(0,-.54),p(0,-.31,side*b),p(0,.05,side*b),p(0,.5));
    if(h){
      path(p(.16,-.36,-.21),p(.16,.12,-.21));
      path(p(.12,-.2,-.08),p(.16,-.2,-.21),p(.16,0,-.21),p(.12,0,-.08));
      path(p(0,.39),p(.13,.45),p(0,.46));
      continue;
    }
    const [span,sweep,front]=({liner:[.53,.18,-.21],business:[.44,.14,-.14],light:[.61,-.13,-.14],fighter:[.36,.32,-.32],plane:[.49,.03,-.15]})[kind];
    path(p(b,front),p(span,sweep,.045),p(span,sweep+.064,.045),p(b,kind === 'fighter' ? .34 : .11));
    path(p(.035,.29),p(.2,.44,.025),p(.19,.49,.025),p(0,.43));
    if(kind==='liner'||kind==='business'){
      const x=kind === 'liner' ? .23 : .117,z=kind==='liner'?-.06:.22,y=kind==='liner'?-.05:0;
      path(p(x-.036,z-.09,y),p(x+.036,z-.09,y),p(x+.024,z+.075,y),p(x-.024,z+.075,y),p(x-.036,z-.09,y));
    }
  }
  path([0,0,.24],[0,h ? .17 : .18,.46],[0,.01,.5]);
  if(h) path([0,.13,-.19],[0,.27,-.19]);
  return lines;
}
const shapes=Object.fromEntries(['heli','liner','light','fighter','business','plane'].map(k=>[k,shape(k)]));
export function fleet(scene,max,options){
  const geometry=new T.BufferGeometry();
  const size=max*Math.max(...Object.values(shapes).map(a=>a.length+24));
  const attr=name=>{
    const b=new T.BufferAttribute(new Float32Array(size),3).setUsage(T.DynamicDrawUsage);
    geometry.setAttribute(name,b); return b;
  };
  const pos=attr('position'),rgb=attr('color');
  const obj=new T.LineSegments(geometry,new T.LineBasicMaterial({vertexColors:true,transparent:true,opacity:.88,depthWrite:false,fog:false}));
  obj.frustumCulled=false;scene.add(obj);
  let n=0;
  return {
    add(kind,p,yaw,color,unit,time){
      const s=Math.sin(yaw)*unit,c=Math.cos(yaw)*unit;
      function point(x,y,z){
        pos.setXYZ(n,p.x+x*c-z*s,p.y+y*unit,p.z+x*s+z*c);
        rgb.setXYZ(n++,color.r,color.g,color.b);
      }
      const v=shapes[kind];
      for(let j=0;j<v.length;j+=3)point(v[j],v[j+1],v[j+2]);
      if(kind==='heli'){
        const phase=options.animate_rotors===false ? .4 : time*.006;
        for(let j=0;j<4;j++){
          const t=phase+j*Math.PI/2;
          point(0,.27,-.19);point(.43*Math.cos(t),.27,-.19+.43*Math.sin(t));
        }
      }
    },
    finish(){
      geometry.setDrawRange(0,n);
      if(n)for(const a of [pos,rgb]){
        a.clearUpdateRanges();a.addUpdateRange(0,n*3);a.needsUpdate=true;
      }
      n=0;
    }
  };
}
