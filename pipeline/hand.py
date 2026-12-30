# hand.glb: WebXR generic hand, Loop-subdivided twice, skin weights carried along
from common import *
import scipy.sparse as sp
b=open('hand/package/dist/profiles/generic-hand/right.glb','rb').read();l=struct.unpack('<I',b[12:16])[0];j=json.loads(b[20:20+l]);o=28+l
def acc(i):
    a=j['accessors'][i];v=j['bufferViews'][a['bufferView']];t={5126:np.float32,5123:np.uint16,5121:np.uint8,5125:np.uint32}[a['componentType']];n={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}[a['type']]
    return np.frombuffer(b,t,a['count']*n,o+v.get('byteOffset',0)+a.get('byteOffset',0)).reshape(-1,n)
p=j['meshes'][0]['primitives'][0];at=p['attributes'];P=acc(at['POSITION']).astype(float);F=acc(p['indices']).reshape(-1,3).astype(int);J=acc(at['JOINTS_0']).astype(int);W=acc(at['WEIGHTS_0']).astype(float);W=W/(W.sum(1,keepdims=True)+1e-9)
sk=j['skins'][0];nj=len(sk['joints']);D=np.zeros((len(P),nj))
for k in range(4): np.add.at(D,(np.arange(len(P)),J[:,k]),W[:,k])
_,f,inv=np.unique(np.round(P,6),axis=0,return_index=True,return_inverse=True);inv=inv.ravel();P=P[f];D=D[f];F=inv[F];F=F[(F[:,0]!=F[:,1])&(F[:,1]!=F[:,2])&(F[:,0]!=F[:,2])]
def loop(P,D,F):
    n=len(P);E=np.sort(np.concatenate([F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]),1);op=np.concatenate([F[:,2],F[:,0],F[:,1]]);U,iv,ct=np.unique(E,axis=0,return_inverse=True,return_counts=True);iv=iv.ravel();m=len(U);so=np.zeros((m,));X=np.c_[P,D]
    S=np.zeros((m,X.shape[1]));np.add.at(S,iv,X[op]);inn=ct==2;eo=np.where(inn[:,None],.375*(X[U[:,0]]+X[U[:,1]])+.125*S,.5*(X[U[:,0]]+X[U[:,1]]))
    val=np.zeros(n);nb=np.zeros_like(X)
    for a,c in((0,1),(1,0)): np.add.at(val,U[:,a],1);np.add.at(nb,U[:,a],X[U[:,c]])
    be=np.where(np.minimum(val,99)==3,3/16,3/(8*np.maximum(val,1)))[:,None];V=(1-val[:,None]*be)*X+be*nb
    bd=np.zeros(n,bool);bd[U[~inn].ravel()]=1;V[bd]=X[bd]
    k=len(F);a,b_,c=n+iv[:k],n+iv[k:2*k],n+iv[2*k:];G=np.concatenate([np.c_[F[:,0],a,c],np.c_[F[:,1],b_,a],np.c_[F[:,2],c,b_],np.c_[a,b_,c]]);R=np.r_[V,eo];return R[:,:3],R[:,3:],G
for _ in range(2): P,D,F=loop(P,D,F)
top=np.argsort(-D,1)[:,:4];w=np.take_along_axis(D,top,1);w/=w.sum(1,keepdims=True);wi=np.round(w*255).astype(int);wi[:,0]+=255-wi.sum(1);N=vnormals(P,F);print(len(P),len(F))
buf=bytearray();bv=[];ac=[]
def add(a,ct,ty,tg=None,**k):
    while len(buf)%4: buf.append(0)
    r=a.tobytes();e={'buffer':0,'byteOffset':len(buf),'byteLength':len(r)}
    if tg:e['target']=tg
    buf.extend(r);bv.append(e);ac.append({'bufferView':len(bv)-1,'componentType':ct,'count':len(a),'type':ty,**k});return len(ac)-1
P32=P.astype(np.float32);A_={'POSITION':add(P32,5126,'VEC3',34962,min=P32.min(0).tolist(),max=P32.max(0).tolist()),'NORMAL':add(N.astype(np.float32),5126,'VEC3',34962),'JOINTS_0':add(top.astype(np.uint8),5121,'VEC4',34962),'WEIGHTS_0':add(wi.astype(np.uint8),5121,'VEC4',34962,normalized=True)}
ix=add(F.astype(np.uint16).ravel(),5123,'SCALAR',34963);ib=add(acc(sk['inverseBindMatrices']).astype(np.float32),5126,'MAT4')
nodes=j['nodes'];mn=[i for i,n in enumerate(nodes) if 'mesh' in n][0];
g={'asset':{'version':'2.0','copyright':'WebXR Input Profiles generic-hand (MIT), subdivided'},'scene':0,'scenes':j['scenes'],'nodes':nodes,'skins':[{**sk,'inverseBindMatrices':ib}],'meshes':[{'name':'hand','primitives':[{'attributes':A_,'indices':ix}]}],'accessors':ac,'bufferViews':bv,'buffers':[{'byteLength':len(buf)}]}
js=json.dumps(g,separators=(',',':')).encode();js+=b' '*(-len(js)%4);buf+=b'\0'*(-len(buf)%4)
open('../assets/hand.glb','wb').write(struct.pack('<III',0x46546C67,2,28+len(js)+len(buf))+struct.pack('<II',len(js),0x4E4F534A)+js+struct.pack('<II',len(buf),0x4E4942)+buf)
