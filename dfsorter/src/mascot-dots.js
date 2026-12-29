// The mascot as dots.
const NS="http://www.w3.org/2000/svg";
const ix=k=>`rgb(${k*20},0,0)`;
const mirror=(p,[x0,y0,vw],q,S,twins)=>{for(const [mid,mine] of twins){const c=(mid-x0)/vw,out=[],k=(c+.5/S)/q-.5,shift=(k-Math.round(k))*q; // slide the dots so a column sits exactly on the middle: no seam
for(const d of p){if(!mine(d[0]*vw+x0,d[1]*vw+y0,d[2])){out.push(d);continue}const o=d[0]+shift-c;if(Math.abs(o)<q*.5){if(p.some(e=>e!==d&&Math.abs(e[1]-d[1])<q*.6&&Math.abs(d[0]-e[0]-q)<q*.5))out.push([c,d[1],d[2]])}else if(o<0)out.push([c+o,d[1],d[2]],[c-o,d[1],d[2]])}p=out}return p};
const sample=async(vb,body,N,twins=[])=>{const [,,vw,vh]=vb,S=vw>700?2300:vw>300?1150:600,T=Math.round(S*vh/vw),im=new Image(),ready=new Promise((f,r)=>{im.onload=f;im.onerror=()=>r(new Error("Particle artwork did not load"))});im.src="data:image/svg+xml,"+encodeURIComponent(`<svg xmlns="${NS}" width="${S}" height="${T}" viewBox="${vb.join(" ")}">${body}</svg>`);await ready;/* not decode(): Safari refuses it for SVG */const cv=document.createElement("canvas");cv.width=S;cv.height=T;const g=cv.getContext("2d",{willReadFrequently:true});g.drawImage(im,0,0);const a=g.getImageData(0,0,S,T).data,on=(x,y)=>x<0||y<0||x>=S||y>=T||a[(y*S+x)*4+3]>140,at=(x,y)=>[x/S,y/S,Math.round(a[(y*S+x)*4]/20)];
const edge=[],tally=new Uint16Array(16);let q=2,p;do{p=[];for(let y=0;y<T;y+=q)for(let x=0;x<S;x+=q){// one dot per cell with enough ink, placed on the ink, so thin lines and small eyes never fall between samples
let n=0,sx=0,sy=0,top=0,best=0;tally.fill(0);const y1=Math.min(T,y+q),x1=Math.min(S,x+q);for(let j=y;j<y1;j++)for(let i=x;i<x1;i++){const o=(j*S+i)*4;if(a[o+3]>140){n++;sx+=i;sy+=j;const c=Math.round(a[o]/20);if(++tally[c]>best){best=tally[c];top=c}}}
if(n>=Math.max(1,q*q*.22))p.push([sx/n/S,sy/n/S,top])}q++}while(p.length>N*.66);p=mirror(p,vb,(q-1)/S,S,twins);
for(let i=p.length-1;i>0;i--){const j=Math.random()*(i+1)|0;[p[i],p[j]]=[p[j],p[i]]}
return {p,edge,ar:vw/vh,sp:(q-1)/S}};

export function mascotDots(figure,N=3000){
const guy=(x,y,k,tuft,face=0,b=90,rx=13,ry=12.3,body)=>`<g transform="translate(${x} ${y}) scale(${k})">${figure({hx:22,hy:27,rx,ry,body,bodyBottom:b,px:256,ink:ix(0),head:"none",tuft:ix(tuft)}).replace(/<circle ([^>]*)fill="[^"]*"/g,`<circle $1fill="${ix(face)}"`).replace(/stroke="[^"]*" stroke-width="1.3"/,`stroke="${ix(face)}" stroke-width="1.5"`)}</g>`;
return sample([2,8,40,57],guy(0,0,1,1,2),N,[[22,()=>true]])}

// The same DFSorter artwork as the DFWorkshop app listing.
const sorterArt=(a,b)=>`<path fill="${a}" d="M16 8h32v5H16zM10 17h44v5H10zM4 26h54v38H4zM24 34v22l19-11z" fill-rule="evenodd"/><path d="M64 38l9-9M64 52l9 9" stroke="${b}" stroke-width="4" stroke-linecap="round"/><g fill="none" stroke="${a}" stroke-width="4"><path d="M79 5h37v30H79zM79 45h37v30H79z"/></g><path d="M89 20l7 7 12-14M90 53l15 15M105 53l-15 15" stroke="${b}" stroke-width="5" fill="none"/>`;
export function workshopDots(){return sample([-2,-2,124,84],sorterArt(ix(0),ix(1)),1800)}
