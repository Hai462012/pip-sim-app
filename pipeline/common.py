import numpy as np, json, struct, os, glob
A='src_assets/'
def load_obj(p, faces=False):
    v=[];vt=[];f=[];ft=[];m=[];cur=None
    with open(p) as fh:
        for l in fh:
            if l.startswith('v '): v.append(l.split()[1:4])
            elif faces and l.startswith('vt '): vt.append(l.split()[1:3])
            elif faces and l.startswith('f '):
                c=[x.split('/') for x in l.split()[1:]]
                f.append([int(x[0])-1 for x in c]); ft.append([int(x[1])-1 for x in c]); m.append(cur)
            elif l.startswith('usemtl'): cur=l.split()[1]
    v=np.array(v,float)
    return (v,np.array(vt,float),f,ft,m) if faces else v
def ict():
    c=A+'ict.npz'
    if not os.path.exists(c):
        v,vt,f,ft,m=load_obj(A+'ict/FaceXModel/generic_neutral_mesh.obj',True)
        d={}
        for p in sorted(glob.glob(A+'ict/FaceXModel/*.obj')):
            n=os.path.basename(p)[:-4]
            if n!='generic_neutral_mesh': d['d_'+n]=(load_obj(p)-v).astype(np.float32)
        q=np.array([x+[-1]*(4-len(x)) for x in f]);qt=np.array([x+[-1]*(4-len(x)) for x in ft])
        np.savez(c,v=v,vt=vt,q=q,qt=qt,m=np.array(m),**d)
    return np.load(c)
def lps():
    b=open(A+'lps/LeePerrySmith.glb','rb').read();l=struct.unpack('<I',b[12:16])[0];o=28+l
    F=np.frombuffer(b,np.uint16,53052,o).reshape(-1,3).astype(int)
    P=np.frombuffer(b,np.float32,9279*3,o+106104).reshape(-1,3).astype(float)
    N=np.frombuffer(b,np.float32,9279*3,o+217452).reshape(-1,3).astype(float)
    U=np.frombuffer(b,np.float32,9279*2,o+328800).reshape(-1,2).astype(float)
    return P,N,U,F
def raster(xy,F,size,z=None):
    """rasterise triangles; returns tri id and bary. xy in pixels"""
    return _r(xy.astype(np.float64),F.astype(np.int64),size,np.zeros(len(xy)) if z is None else z.astype(np.float64))
import numba as nb
@nb.njit
def _r(xy,F,S,z):
    T=np.full((S,S),-1,np.int32);B=np.zeros((S,S,3),np.float32);Z=np.full((S,S),-1e18)
    for i in range(len(F)):
        a,b,c=F[i];x0,y0=xy[a];x1,y1=xy[b];x2,y2=xy[c]
        d=(x1-x0)*(y2-y0)-(x2-x0)*(y1-y0)
        if abs(d)<1e-12: continue
        for y in range(max(0,int(np.floor(min(y0,y1,y2)))),min(S-1,int(np.ceil(max(y0,y1,y2))))+1):
            for x in range(max(0,int(np.floor(min(x0,x1,x2)))),min(S-1,int(np.ceil(max(x0,x1,x2))))+1):
                w1=((x-x0)*(y2-y0)-(x2-x0)*(y-y0))/d;w2=((x1-x0)*(y-y0)-(x-x0)*(y1-y0))/d;w0=1-w1-w2
                if w0>=-1e-4 and w1>=-1e-4 and w2>=-1e-4:
                    zz=w0*z[a]+w1*z[b]+w2*z[c]
                    if zz>Z[y,x]: Z[y,x]=zz;T[y,x]=i;B[y,x,0]=w0;B[y,x,1]=w1;B[y,x,2]=w2
    return T,B
def tri(q):
    t=q[:,3]>=0
    return np.concatenate([q[:,[0,1,2]],q[t][:,[0,2,3]]])
def vnormals(P,F):
    n=np.cross(P[F[:,1]]-P[F[:,0]],P[F[:,2]]-P[F[:,0]]);N=np.zeros_like(P)
    for k in range(3): np.add.at(N,F[:,k],n)
    return N/(np.linalg.norm(N,axis=1,keepdims=True)+1e-12)
def shot(P,F,S,view=np.eye(3),c=None,s=None,tex=None,uv=None):
    Q=P@view.T
    if c is None: c=(Q.max(0)+Q.min(0))/2;s=S*.95/np.ptp(Q,axis=0)[:2].max()
    xy=np.c_[(Q[:,0]-c[0])*s+S/2,S/2-(Q[:,1]-c[1])*s]
    T,B=raster(xy,F,S,Q[:,2]);N=vnormals(Q,F)
    f=F[T];n=(N[f]*B[...,None]).sum(2);sh=np.clip(n@np.array([.3,.4,.85]),0.05,1)
    im=np.repeat((sh*255)[...,None],3,2)
    if tex is not None:
        u=(uv[f]*B[...,None]).sum(2);h,w=tex.shape[:2]
        im=tex[np.clip((u[...,1]*h).astype(int),0,h-1),np.clip((u[...,0]*w).astype(int),0,w-1)]*(.35+.65*sh[...,None])
    im[T<0]=0
    return im.astype(np.uint8),T,B
_l=lps
def lps():
    P,N,U,F=_l();U=U.copy();U[:,1]=1-U[:,1];return P,N,U,F
