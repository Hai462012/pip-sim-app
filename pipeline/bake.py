# Bake 4K face / 2K back-head texture sets into ICT UVs from the registered scan
from common import *
import cv2
from scipy.spatial import cKDTree
from scipy import ndimage as ndi
OUT='../assets/'
d=ict();v=d['v'];q=d['q'][:11144];qt=d['qt'][:11144];vt=d['vt']
r=np.load('/tmp/reg.npz');X=r['X'];P,N,U,F=lps()
tree=cKDTree(r['C']);ti=r['ti']
COL=cv2.imread(A+'lps/Map-COL.jpg').astype(np.float32)/255
SPC=cv2.imread(A+'lps/Map-SPEC.jpg',0).astype(np.float32)/255
DSP=cv2.imread(A+'lps/Infinite-Level_02_Disp_NoSmoothUV-4096.jpg',0).astype(np.float32)/255
@nb.njit(parallel=True)
def project(Q,cand,P,F,U):
    O=np.zeros((len(Q),2),np.float32)
    for i in nb.prange(len(Q)):
        best=1e9
        for t in cand[i]:
            a=P[F[t,0]];e0=P[F[t,1]]-a;e1=P[F[t,2]]-a;p=Q[i]-a
            d00=(e0*e0).sum();d01=(e0*e1).sum();d11=(e1*e1).sum();d20=(p*e0).sum();d21=(p*e1).sum()
            den=d00*d11-d01*d01
            if den<1e-14: continue
            y=(d11*d20-d01*d21)/den;z=(d00*d21-d01*d20)/den;x=1-y-z
            x=max(x,0.);y=max(y,0.);z=max(z,0.);s=x+y+z;x/=s;y/=s;z/=s
            c=x*P[F[t,0]]+y*P[F[t,1]]+z*P[F[t,2]]-Q[i];dd=(c*c).sum()
            if dd<best:
                best=dd;O[i]=x*U[F[t,0]]+y*U[F[t,1]]+z*U[F[t,2]]
    return O
def fill(img,mask):
    # nearest-extend outside islands
    idx=ndi.distance_transform_edt(~mask,return_distances=False,return_indices=True)
    return img[idx[0],idx[1]]
def pushpull(img,w):
    # smooth fill where w==0
    if min(w.shape)<=4: return (img*w[...,None]).sum((0,1),keepdims=True)/max(w.sum(),1e-6)*np.ones_like(img)
    h=(w.shape[1]//2,w.shape[0]//2)
    iw=cv2.resize(img*w[...,None],h,interpolation=cv2.INTER_AREA);ww=cv2.resize(w,h,interpolation=cv2.INTER_AREA)
    lo=pushpull(iw/np.maximum(ww,1e-6)[...,None],np.minimum(ww*1.0,1))
    up=cv2.GaussianBlur(cv2.resize(lo,(w.shape[1],w.shape[0]),interpolation=cv2.INTER_LINEAR),(0,0),1.5)
    return img*w[...,None]+up*(1-w[...,None])
def tile(k,quads,size):
    qv,qu=q[quads],qt[quads];t=qv[:,3]>=0
    tv=np.concatenate([qv[:,:3],qv[t][:,[0,2,3]]]);tu=np.concatenate([qu[:,:3],qu[t][:,[0,2,3]]])
    uv=vt.copy();uv[:,0]-=k;G=1024
    T,B=raster(np.c_[uv[:,0]*G-.5,(1-uv[:,1])*G-.5],tu,G);m=T>=0
    get=lambda a:(a[tv[T]]*B[...,None]).sum(2)
    pos=get(X);Q=pos[m];_,ii=tree.query(Q,k=10,workers=2)
    u=np.zeros((G,G,2),np.float32);u[m]=project(Q,ti[ii],P,F,U);u=fill(u,m)
    big=cv2.resize(u,(size,size),interpolation=cv2.INTER_LINEAR)
    s=lambda a:cv2.remap(a,big[...,0]*a.shape[1]-.5,big[...,1]*a.shape[0]-.5,cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)
    rest=fill(get(v[:len(X)]).astype(np.float32),m)
    return dict(col=np.clip(s(COL),0,1),spec=np.clip(s(SPC),0,1),disp=s(DSP),rest=rest,mask=m,tv=tv,T=T,B=B)
if __name__=='__main__':
    f=tile(0,slice(0,9230),4096);h=tile(1,slice(9230,11144),2048)
    np.savez('/tmp/tiles.npz',**{'f_'+k:x for k,x in f.items()},**{'h_'+k:x for k,x in h.items()})
    s=lambda a:cv2.resize(a,(900,900),interpolation=cv2.INTER_AREA)
    g=lambda a:np.repeat(s(a)[...,None],3,2)
    cv2.imwrite('/tmp/t.png',np.vstack([np.hstack([s(f['col']),g(f['spec'])]),np.hstack([g(f['disp']),s(h['col'])])])*255)
