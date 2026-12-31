// Deterministic landscape plates. Coordinates use a 1440 × 450 panorama.
const cache=new Map()
export function paint(art){
 if(cache.has(art))return cache.get(art)
 let seed=47
 const R=()=> (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
 const c=document.createElement('canvas'),p=c.getContext('2d')
 const W=1440,H=450
 c.width=W*1.5;c.height=H*1.5;p.scale(1.5,1.5)
 const rect=(color,x,y,w,h)=>{p.fillStyle=color;p.fillRect(x,y,w,h)}
 function grad(y,b,...colors){
   const g=p.createLinearGradient(0,y,0,b)
   colors.forEach((col,i)=>g.addColorStop(i/(colors.length-1),col))
   return g
 }
 function dot(color,x,y,r,ry=r){
   p.fillStyle=color;p.beginPath();p.ellipse(x,y,r,ry,0,0,Math.PI*2);p.fill()
 }
 function glow(x,y,r,color){
   const g=p.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00');dot(g,x,y,r)
 }
 function poly(color,...a){
   p.beginPath();for(let i=0;i<a.length;i+=2)p.lineTo(a[i],a[i+1]);p.closePath();p.fillStyle=color;p.fill()
 }
 function path(d,col){p.fillStyle=col;p.fill(new Path2D(d))}
 function at(x,y,z,fn){p.save();p.translate(x,y);p.scale(z,z);fn();p.restore()}
 function birds(x,y,n,color){
   for(let i=0;i<n;i++)at(x+R()*134,y+R()*52,.25+R()*.65,()=>path('M-13 -5 Q-4 -5 0 1 Q4 -6 12 -7 Q4 -4 0 4 Q-6 -3 -13 -5',color))
 }
 function ridge(points,color,rough=13,base=460,trees=0){
   const a=[0,base]
   function split(x,y,u,v,d){
     if(u-x<2){a.push(x,y);return}
     let m=(x+u)/2,h=(y+v)/2+(R()-.5)*d
     split(x,y,m,h,d*.68);split(m,h,u,v,d*.68)
   }
   for(let i=2;i<points.length;i+=2)split(...points.slice(i-2,i+2),rough)
   poly(color,...a,W,points.at(-1),W,base)
   if(trees)for(let i=2;i<a.length;i+=2){
     const x=a[i],y=a[i+1],h=R()*trees
     poly(color,x-h*.24,y+4,x,y-h,x+h*.21,y+4)
   }
 }
 function clouds(col,limit){
   for(let i=0;i<65;i++){
     let x=R()*W,y=R()*limit,r=10+R()*106
     for(let j=0;j<18;j++)dot(col,x+R()*r,y+R()*10,r*R()*.86,R()*r*.086)
   }
 }
 function water(y,x,r,color,light){
   rect(color,0,y,W,H-y)
   for(let i=0;i<3600;i++){
     let u=R()*W,v=R()*(H-y),a=R()
     if(i%3===0)u=x+(R()-R())*(v+r)
     rect(Math.abs(u-x)<a*(r+v*.6)?light:R()>.5?'#f8f5da22':'#0c213525',u,y+v,1+R()*(7+v*.25),.36+R()*1.3)
   }
 }
 function palace(x,y,z,n){
   at(x,y,z,()=>{
     const ink='#1a2228'
     rect(ink,-18,-n*21,36,n*21)
     for(let k=0;k<n;k++)at(0,-k*21,1-k*.045,()=>{
       rect('#432c29',-23,-18,46,18)
       for(let j=-20;j<=20;j+=5)rect(R()>.26?'#ffb151':'#96573c',j,-13,2.4,6)
       rect(ink,-29,-4,58,4)
       for(let j=-28;j<=28;j+=4)rect(ink,j,-8,1,7)
       path('M-44 -23 Q-23 -16 0 -37 Q23 -16 44 -23 L36 -16 Q0 -11 -36 -16Z',ink)
       path('M-44 -23 Q-23 -16 0 -37 Q-24 -18 -44 -25Z','#d79259')
       for(let j of [-36,36]){rect(ink,j,-19,1,9);dot('#f08537',j,-9,1.6,2)}
     })
     rect(ink,-1,-n*21-33,2,30);dot(ink,0,-n*21-24,2.6)
   })
 }
 function traveler(x,y,z,red=true){
   at(x,y,z,()=>{
     const ink='#111a21'
     path('M-8 -57 L4 -59 L10 -45 L7 -36 L20 -5 L10 -2 L6 -12 L8 0 L2 0 L-3 -25 L-10 0 L-17 0 L-12 -13 L-25 -5 L-12 -39 L-16 -43 Z',ink)
     dot(ink,-2,-63,6,8)
     if(red){poly(ink,-20,-63,-3,-75,17,-63)
       path('M-11 -58 Q-27 -61 -37 -51 T-79 -49 Q-59 -37 -36 -47 T4 -54 L-7 -50 Z','#c34621')
       poly(ink,18,-46,20,-45,-28,-13,-32,-12)
     }
   })
 }
 function stars(){
  for(let i=0;i<850;i++)dot('#fffad6'+(R()>.8?'ce':'66'),R()*W,R()*310,R()**3*1.3+.2)
 }
 if(art==='ming'){
   rect(grad(0,325,'#395361','#86ada1','#e8ddaf','#f5c787'),0,0,W,H)
   glow(922,138,215,'#ffda91dd');dot('#fff4cc',922,138,56)
   clouds('#fdf0cc20',226)
   ridge([0,128,510,100,705,188,866,144,967,198,1140,92,1440,128],'#789990',65,309)
   ridge([0,178,460,120,615,181,767,163,877,249,1110,169,1250,132,1440,210],grad(154,299,'#446f6b','#c9c29a'),40,310,8)
   for(let i=0;i<31;i++){
     const x=530+i*31+R()*16,y=286+R()*18,z=.6+R()*.45
     at(x,y,z,()=>{
       rect('#ddd4b3',-24,-39,48,40)
       rect('#757767',-9,-24,9,24)
       rect('#3e534e',6,-22,9,11)
       path('M-33 -34 L-14 -55 L15 -55 L32 -34Z','#293f40')
     })
   }
   palace(1160,274,.88,5)
   water(304,926,28,grad(304,450,'#c5c29d','#4e7770','#143541'),'#fff0bc99')
   path('M526 310 Q820 201 1135 279 L1302 304 L1302 325 L1090 307 Q1010 231 930 314 L851 317 Q778 266 705 315Z','#314849')
   path('M552 300 Q860 192 1142 272 L1272 293 L1268 301 Q918 198 557 308Z','#203b3e')
   for(let i=0;i<34;i++)rect('#314743',618+i*16,231+Math.pow(i-17,2)*.14,3,16)
   const sail=(x,y,z)=>at(x,y,z,()=>{
     path('M-85 -11 Q-18 -2 85 -14 L57 2 L-62 3Z','#142f34')
     rect('#263539',-6,-141,3,130)
     path('M-2 -132 Q48 -102 47 -28 L-2 -17Z','#b77042')
     path('M-10 -122 L-46 -38 L-10 -24Z','#d69a58')
     for(let j=0;j<5;j++)poly('#643f2c',-2,-41-j*17,44-j*4,-46-j*15,44-j*4,-44-j*15,-2,-39-j*17)
     dot('#ffcb78',61,-18,3,5);glow(61,-18,17,'#ffaa41cc')
   })
   sail(1002,371,1.02);sail(834,328,.42);sail(1245,327,.31)
   birds(742,76,9,'#213d40')
   ridge([0,121,377,206,637,351,936,458,1122,433,1328,324,1440,308],'#122f34',21,460,14)
   traveler(735,382,.95,false)
 }else if(art==='tang'){
   rect(grad(0,350,'#505669','#ce8067','#ffbd72','#ffe8aa'),0,0,W,H)
   glow(950,163,300,'#ffb751dd');dot('#fff7c6',956,167,68)
   clouds('#ffdea316',225)
   ridge([0,130,470,182,578,122,660,187,772,114,880,212,957,251,1080,178,1133,211,1270,97,1440,133],grad(92,270,'#765666','#f4ac6e'),72)
   ridge([0,113,550,100,710,206,776,177,882,243,988,275,1090,235,1170,162,1260,224,1440,129],grad(110,295,'#4b4656','#b9715a','#ffc680'),49)
   ridge([0,130,480,83,656,214,702,199,881,283,985,300,1117,252,1200,211,1440,112],grad(155,307,'#233348','#895255','#f7aa64'),42,330,6)
   for(let i=0;i<27;i++)palace(1030+R()*360,295+R()*15,.22+R()*.29,1+Math.floor(R()*2))
   palace(1182,267,.85,6);palace(1112,280,.64,3)
   ridge([0,120,450,160,680,246,780,283,900,302,1000,307,1120,267,1200,252,1304,223,1440,141],grad(230,317,'#202930','#754339'),17,320,8)
   for(let i=0;i<28;i++)palace(1060+R()*365,299+R()*16,.27+R()*.36,1)
   water(311,956,56,grad(311,450,'#fcb16a','#a96252','#423346'),'#ffe39da8')
   birds(765,97,8,'#482f31');birds(986,201,5,'#603c37')
   ridge([0,60,382,190,525,248,685,298,789,317,880,330,987,358,1138,392,1260,324,1440,263],'#312632',20,500,7)
   // A channel of light between the near headlands.
   water(336,942,33,grad(336,453,'#e49657','#734253'),'#ffe089aa')
   ridge([0,110,420,212,655,291,750,324,848,335,922,360,965,395,1110,452,1320,339,1440,299],'#16222c',27,460,7)
   ridge([0,220,470,290,678,373,798,336,865,338,884,347,852,363,948,450,1440,455],'#0c151d',16)
   traveler(814,339,1.23)
   for(let i=0;i<3;i++)at(996+i*53,364-i*17,i===0?.66:.35,()=>{
     path('M-48 -6 Q-8 1 49 -6 L36 2H-35Z M-24 -4 Q-18 -26 17 -15 L25 -4Z','#38272d')
     rect('#34232c',30,-28,1.5,26);dot('#ffd571',30,-22,3,4);glow(30,-22,14,'#ff8c37bb')
   })
   ridge([0,459,1171,441,1280,357,1360,318,1440,256],'#101920',18,470,18)
   palace(1397,301,1.44,3)
   function pine(x,y,len,angle,w){
     const u=x+Math.cos(angle)*len,v=y+Math.sin(angle)*len
     poly('#111a21',x,y-w,u,v-w*.43,u,v+w*.34,x,y+w)
     if(len>26){pine(u,v,len*.73,angle+R()*.68-.3,w*.68);pine(u,v,len*.62,angle+.95-R()*1.9,w*.54)}
     else for(let j=0;j<38;j++)dot('#111b22e8',u+(R()-.5)*55,v+(R()-.5)*16,2+R()*8,R()*4)
   }
   pine(1474,30,103,2.86,15);pine(1459,153,72,3.85,10)
 }else if(art==='neon'){
   rect(grad(0,398,'#08152d','#37348c','#e664ac','#ffaf8a'),0,0,W,H)
   stars();dot('#ff9aba',1040,205,78);clouds('#f886ba0d',210)
   for(let j=0;j<4;j++)for(let x=0;x<W;){
     const w=16+R()*54,y=58+R()*200+j*35
     const col=['#6750a0','#342f75','#191c48','#0b122b'][j]
     rect(col,x,y,w,450);rect(col,x+w*.22,y-15,w*.56,20);rect(col,x+w*.5,y-55,2,60)
     const neon=R()>.48?'#54ebff':'#ff55a6'
     if(j>0)for(let a=4;a<w-5;a+=6)for(let b=y+6;b<430;b+=9)
       if(R()>.6)rect(R()>.56?neon:'#ffd8899a',x+a,b,3,4)
     if(j>1){rect(neon,x+3,y+4,3,29+R()*100);glow(x+4,y+16,25,neon+'83')}
     x+=w+2
   }
   at(870,350,1,()=>{rect('#121330',-41,-285,82,315);poly('#13142d',-45,-285,26,-349,35,-277);rect('#44eeff',21,-335,4,250);rect('#ff4598',-36,-278,6,156);for(let i=0;i<32;i++)rect('#7887ff',-22,-261+i*7,31,2)})
   rect('#090d22',0,392,W,60);traveler(1003,400,1.25,false)
   for(let i=0;i<420;i++)rect('#67b7f64f',R()*1440,395+R()*60,2+R()*42,.9)
 }else if(art==='sky'){
   rect(grad(0,398,'#256694','#70cbd1','#fff3be'),0,0,W,H)
   glow(1084,142,255,'#fff6cbbb');clouds('#fffae532',380)
   ridge([0,170,669,153,769,295,949,316,1150,167,1270,222,1440,88],'#669f9c',130)
   ridge([0,126,692,275,950,409,1214,263,1440,165],'#306c72',90,460,32)
   function island(x,y,z){at(x,y,z,()=>{
     poly('#235253',-134,0,-72,-14,118,-8,83,57,64,49,38,135,12,88,-32,123,-88,39)
     for(let j=0;j<40;j++){
       const a=(R()-.5)*220
       poly('#48726a',a,-8,a+8,0,a+6,R()*91)
     }
     for(let i=0;i<34;i++){
       const u=(R()-.5)*134,h=R()*81+(80-Math.abs(u))*.95,b=10+R()*21
       rect('#ffeaba',u,-h,b,h);rect('#9cada2',u+b*.58,-h,b*.43,h)
       poly('#33516a',u-4,-h,u+b*.5,-h-b*2,u+b+3,-h)
       for(let j=0;j<h/17;j++)rect('#476374',u+3,-h+7+j*16,3,7)
     }
     for(let j=0;j<200;j++)dot(['#498866','#84a754','#245d51'][j%3],R()*252-126,-R()*20,3+R()*13)
     for(let j=0;j<28;j++)rect(grad(0,190,'#dbffffc3','#baffff00'),-62+R()*26,-5,1+R()*4,260)
   })}
   island(737,170,.45);island(1157,155,.35);island(950,263,1.15);birds(1030,83,7,'#284650')
   ridge([0,100,666,254,812,401,985,466,1190,320,1440,162],'#113e40',70,450,51)
 }else if(art==='mars'){
   rect(grad(0,375,'#281632','#973e40','#f08245','#ffdd84'),0,0,W,H);stars()
   dot(grad(30,289,'#ffbf74','#cc5447','#fd996456'),962,159,137)
   p.save();p.translate(962,159);p.rotate(-.32)
   for(let i=0;i<105;i++){p.strokeStyle='#ffe6a755';p.lineWidth=R()*2;p.beginPath();p.ellipse(0,0,183+R()*128,19+R()*25,0,0,Math.PI);p.stroke()}
   p.restore();clouds('#fb83540d',300)
   ridge([0,224,718,184,920,303,1053,259,1131,133,1212,199,1440,176],'#973b2f',60)
   ridge([0,271,691,224,908,348,1016,317,1208,234,1440,243],'#58222a',65)
   ridge([0,340,755,303,926,375,1194,308,1440,370],grad(301,446,'#ff9948','#c14f2a','#55212c'),20)
   for(let i=0;i<420;i++)rect('#36162e68',R()*1440,366+R()*89,2+R()*17,R()*3)
   at(902,385,1,()=>{
    rect('#281925',-16,-64,32,43);dot('#ffc695',0,-72,13);dot('#221525',3,-71,11)
    for(let j of [-1,1]){rect('#271627',j*9-5,-27,10,29);rect('#37202a',j*18-4,-58,8,33)}
    rect('#ffb75d',-9,-56,3,27);poly('#3b1829',-12,0,19,0,-84,49,-128,48)
   })
 }else{
   rect(grad(0,342,'#0e1939','#3f6195','#abd4e0'),0,0,W,H)
   stars();glow(894,137,159,'#e0f5ffba');dot('#f1fffc',894,137,62)
   clouds('#95c6dc12',300);birds(760,151,6,'#232f50')
   ridge([0,124,700,212,889,303,1170,236,1440,107],'#425780',50)
   water(294,894,40,grad(294,450,'#6a96b0','#111d40'),'#cbf2ff91')
   poly('#fef9d133',1056,139,480,195,500,324)
   poly('#ced4d1',1021,300,1040,140,1066,140,1086,300);poly('#27314b',1055,146,1067,146,1086,300,1059,300)
   rect('#15243b',1028,151,52,7);rect('#ffef93',1037,125,34,26)
   poly('#14243b',1025,126,1053,100,1081,126);glow(1051,137,70,'#ffcc5bb3')
   ridge([0,445,720,453,885,367,1005,270,1106,263,1240,345,1440,236],'#122237',44,460,8)
   for(let i=0;i<33;i++)dot('#ffbe6d',1093+R()*107,306+R()*38,1+R()*2)
 }
 const data=p.getImageData(0,0,c.width,c.height)
 for(let j=0;j<data.data.length;j+=4){
   const f=(R()-.5)*16
   for(let a=0;a<3;a++)data.data[j+a]+=f
 }
 p.putImageData(data,0,0)
 const url=c.toDataURL('image/jpeg',.93)
 cache.set(art,url)
 return url
}
