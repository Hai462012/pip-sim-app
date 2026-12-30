# Eyelash strip grids + tiling room materials (walnut, terrazzo, fabric, nonwoven, brushed metal)
from common import *
import cv2
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
OUT='../assets/'
d=ict();v=d['v'];vt=d['vt'];q=d['q'][25304:26384];qt=d['qt'][25304:26384]
u=np.unique(np.c_[q.ravel(),qt.ravel()],axis=0)  # same ordering as GLB 'lash'
rm={(a,b):i for i,(a,b) in enumerate(u)};Q=np.array([[rm[(a,b)] for a,b in zip(x,y)] for x,y in zip(q,qt)])
n=len(u);c=connected_components(coo_matrix((np.ones(3*len(Q)),(np.r_[Q[:,0],Q[:,1],Q[:,2]],np.r_[Q[:,1],Q[:,2],Q[:,3]])),(n,n)))[1]
skin=cKDTree(v[:9409]+0);out=[]
for k in range(c.max()+1):
    i=np.where(c==k)[0];uv=vt[u[i,1]];P=v[u[i,0]]
    lab=lambda a:np.cumsum(np.r_[0,np.diff(np.sort(a))>.008])[np.argsort(np.argsort(a))]
    r=lab(uv[:,1]);cc=lab(uv[:,0])
    if (r.max()+1)*(cc.max()+1)!=len(i): print('irregular',k,len(i),r.max()+1,cc.max()+1);continue
    g=np.zeros((r.max()+1,cc.max()+1),int);g[r,cc]=i
    d0=skin.query(v[u[g[0],0]])[0].mean();d1=skin.query(v[u[g[-1],0]])[0].mean()
    dl=skin.query(v[u[g[:,0],0]])[0].mean();dr=skin.query(v[u[g[:,-1],0]])[0].mean()
    if max(dl,dr)-min(dl,dr)>abs(d1-d0) and g.shape[0]>g.shape[1]: g=g.T;d0,d1=dl,dr
    if d1<d0: g=g[::-1]
    out.append(g.tolist());L=np.linalg.norm(v[u[g[0],0]]-v[u[g[-1],0]],axis=1).mean()
    print(k,g.shape,round(d0,3),round(d1,3),'len',round(L,2),v[u[g[0],0]].mean(0).round(1))
json.dump(out,open(OUT+'lash_grid.json','w'),separators=(',',':'))
M=1024;R=np.random.default_rng(3)
def tn(cy,cx,seed,s=M):
    r=np.random.default_rng(seed).normal(size=(cy,cx));z=ndi.zoom(np.tile(r,(3,3)),(s/cy,s/cx),order=3,mode='nearest',grid_mode=True)[s:2*s,s:2*s];return z/z.std()
def nm(h,k):
    gx=(np.roll(h,-1,1)-np.roll(h,1,1))/2*k;gy=(np.roll(h,-1,0)-np.roll(h,1,0))/2*k;l=1/np.sqrt(1+gx*gx+gy*gy)
    return (np.dstack([l,gy*l,-gx*l])*.5+.5)*255
W=lambda n,a,qy=88:cv2.imwrite(OUT+n,np.clip(a,0,255).astype(np.uint8),[cv2.IMWRITE_JPEG_QUALITY,qy])
# walnut, grain vertical
y,x=np.mgrid[0:M,0:M]/M
w=tn(3,10,1)*.5+tn(5,28,2)*.25
rg=np.sin((x*9+w*.55)*2*np.pi)*.5+.5;fib=tn(8,400,4)*.5+tn(20,512,5)*.5+tn(6,180,6)*.5
t=np.clip(.35+.38*rg+.12*fib+.1*tn(4,6,7),0,1)[...,None]
W('walnut.jpg',(np.array([38,60,96])*(1-t)+np.array([84,124,176])*t)*(1-.25*np.clip(fib-1.2,0,1))[...,None])
# terrazzo
base=np.full((M,M,3),(214,220,224),float)+tn(20,20,8)[...,None]*2+R.normal(size=(M,M,1))*2
g=R.random((1500,2));t3=cKDTree(np.concatenate([g+[a,b] for a in(-1,0,1) for b in(-1,0,1)]));dd,ii=t3.query(np.c_[(y+tn(60,60,11)*.0016).ravel(),(x+tn(60,60,12)*.0016).ravel()],k=2)
dd=dd.reshape(M,M,2);ii=(ii[:,0]%1500).reshape(M,M);siz=R.random(1500);cols=np.array([[190,196,200],[150,158,166],[228,232,236],[176,190,208],[120,124,130],[205,200,196]])[R.integers(0,6,1500)]
e=(dd[...,1]-dd[...,0])*M;mk=np.clip((e-3-9*siz[ii])/1.5,0,1)[...,None]*(siz[ii]>.25)[...,None]
W('terrazzo.jpg',base*(1-mk)+(cols[ii]+tn(90,90,13)[...,None]*4)*mk)
# woven fabric + nonwoven + plaster normals
S=512;y,x=np.mgrid[0:S,0:S];f=64
a=np.abs(np.sin(np.pi*x*f/S));b=np.abs(np.sin(np.pi*y*f/S));chk=((x*f//S+y*f//S)%2)
h=np.where(chk==1,a**.6*(.6+.4*b),b**.6*(.6+.4*a))+tn(64,64,20,S)*.05
W('fabric_n.jpg',nm(ndi.gaussian_filter(h,.8,mode='wrap'),2.4))
dots=np.exp(-(((x%16)-8)**2+((y%16)-8)**2)/9.)
fz=sum(tn(a,b,30+i,S) for i,(a,b) in enumerate([(90,20),(20,90),(60,60)]))*.12
W('nonwoven_n.jpg',nm(ndi.gaussian_filter(fz-dots*.9,.8,mode='wrap'),2.))
W('plaster_n.jpg',nm(ndi.gaussian_filter(tn(80,80,40,S)*.5+tn(30,30,41,S),1,mode='wrap'),.6))
