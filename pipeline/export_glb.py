# head.glb: ICT base + 40 identity morphs + expression morphs, int16 quantised (KHR_mesh_quantization)
from common import *
OUT='../assets/head.glb'
d=ict();v=d['v'];q=d['q'];qt=d['qt'];vt=d['vt']
LRS=['eyeBlink','eyeSquint','eyeWide','eyeLookDown','eyeLookUp','browDown','browInnerUp','browOuterUp','cheekSquint','noseSneer','mouthSmile','mouthFrown','mouthPress','mouthStretch','mouthDimple','mouthUpperUp','mouthLowerDown']
EXPR=[n+x for n in LRS for x in('_L','_R')]+['jawOpen','mouthPucker','mouthShrugLower','mouthRollLower','mouthLeft','mouthRight']
ex={n:d['d_'+n].astype(float) for n in EXPR}
ids={f'id{i:02d}':d[f'd_identity{i:03d}'].astype(float) for i in range(40)}
for i in (0,1,5,10,20,39): print(i,np.abs(ids[f'id{i:02d}'][:11248]).max(),ids[f'id{i:02d}'][:11248].std())
T={**ex,**ids}
parts={'skin':[(0,11144),(13226,14034)],'mouth':[(11144,13226)],'eyeL':[(21496,22296)],'eyeR':[(23094,23894)],'tear':[(24692,25018)],'lash':[(25304,26384)],'gums':[(14034,17006)],'teeth':[(17006,21496)]}
buf=bytearray();bv=[];acc=[];meshes=[];nodes=[]
def view(b,target=None,stride=None):
    while len(buf)%4: buf.append(0)
    e={'buffer':0,'byteOffset':len(buf),'byteLength':len(b)}
    if target:e['target']=target
    if stride:e['byteStride']=stride
    buf.extend(b);bv.append(e);return len(bv)-1
def vec(a,s):
    i=np.zeros((len(a),4),np.int16);i[:,:3]=np.round(a/s*32767);k=view(i.tobytes(),34962,8)
    acc.append({'bufferView':k,'componentType':5122,'normalized':True,'count':len(a),'type':'VEC3','min':[int(x)/32767 for x in i[:,:3].min(0)],'max':[int(x)/32767 for x in i[:,:3].max(0)]});return len(acc)-1
S=20.
def sparse(a,s):   # expression morphs touch few vertices: glTF sparse accessors
    i=np.round(a/s*32767).astype(np.int16);nz=np.where(np.abs(i).max(1)>1)[0]
    if len(nz)==0: nz=np.array([0])
    vi=view(nz.astype(np.uint16).tobytes());vv=view(i[nz].tobytes());full=np.zeros_like(i);full[nz]=i[nz]
    acc.append({'componentType':5122,'normalized':True,'count':len(a),'type':'VEC3','min':[int(x)/32767 for x in full.min(0)],'max':[int(x)/32767 for x in full.max(0)],'sparse':{'count':len(nz),'indices':{'bufferView':vi,'componentType':5123},'values':{'bufferView':vv}}});return len(acc)-1
for n,rs in parts.items():
    Q=np.concatenate([q[a:b] for a,b in rs]);QT=np.concatenate([qt[a:b] for a,b in rs])
    tr=Q[:,3]<0;Q=Q.copy();QT=QT.copy()
    key=np.c_[Q.ravel(),QT.ravel()];ok=key[:,0]>=0
    u,inv=np.unique(key[ok],axis=0,return_inverse=True);full=np.full(len(key),-1);full[ok]=inv.ravel();QQ=full.reshape(-1,4)
    pos=v[u[:,0]];uv=vt[u[:,1]].copy()
    F=[]
    for a,b,c,e in QQ: F+= [a,b,c,a,c,e] if e>=0 else [a,b,c,a,c,c]   # quads stay as consecutive triangle pairs
    F=np.array(F,np.uint16)
    N=vnormals(v,tri(q))[u[:,0]]
    at={'POSITION':vec(pos,S)}
    i8=np.zeros((len(N),4),np.int8);i8[:,:3]=np.round(N*127);acc.append({'bufferView':view(i8.tobytes(),34962,4),'componentType':5120,'normalized':True,'count':len(N),'type':'VEC3'});at['NORMAL']=len(acc)-1
    uv[:,1]=1-uv[:,1]
    acc.append({'bufferView':view(uv.astype(np.float32).tobytes(),34962),'componentType':5126,'count':len(uv),'type':'VEC2'});at['TEXCOORD_0']=len(acc)-1
    _,pid=np.unique(u[:,0],return_inverse=True)
    acc.append({'bufferView':view(pid.astype(np.float32).tobytes(),34962),'componentType':5126,'count':len(pid),'type':'SCALAR'});at['_POSID']=len(acc)-1
    acc.append({'bufferView':view(F.tobytes(),34963),'componentType':5123,'count':len(F),'type':'SCALAR'});ix=len(acc)-1
    T_={k:t for k,t in T.items() if not(n in('gums','teeth') and k.startswith('id') and int(k[2:])>15) and not(n in('eyeL','eyeR') and k in ex)}
    tg=[{'POSITION':(sparse if k in ex else vec)(t[u[:,0]],S)} for k,t in T_.items()]
    meshes.append({'name':n,'primitives':[{'attributes':at,'indices':ix,'targets':tg}],'extras':{'targetNames':list(T_)}});nodes.append({'name':n,'mesh':len(meshes)-1,'scale':[S]*3})
j=json.dumps({'asset':{'version':'2.0','generator':'DEVHAI pipeline','copyright':'Topology and shapes: ICT-FaceKit (MIT, USC ICT)'},'extensionsUsed':['KHR_mesh_quantization'],'extensionsRequired':['KHR_mesh_quantization'],'scene':0,'scenes':[{'nodes':list(range(len(nodes)))}],'nodes':nodes,'meshes':meshes,'accessors':acc,'bufferViews':bv,'buffers':[{'byteLength':len(buf)}]},separators=(',',':')).encode()
j+=b' '*(-len(j)%4);buf+=b'\0'*(-len(buf)%4)
open(OUT,'wb').write(struct.pack('<III',0x46546C67,2,28+len(j)+len(buf))+struct.pack('<II',len(j),0x4E4F534A)+j+struct.pack('<II',len(buf),0x4E4942)+buf)
print(os.path.getsize(OUT)/1e6)
