# Clean albedo (no beard/brow), stubble/lip/brow masks, normals, AO + thickness, tiling micro-skin
from bake import *
z=np.load('/tmp/tiles.npz');f={k[2:]:z[k] for k in z.files if k[0]=='f'};h={k[2:]:z[k] for k in z.files if k[0]=='h'}
rng=np.random.default_rng(7);S=4096
def poly(pts,size,blur):
    m=np.zeros((1024,1024),np.float32);cv2.fillPoly(m,[(np.array(pts)*1024/900).astype(np.int32)],1.);m=cv2.GaussianBlur(m,(0,0),blur);return cv2.resize(m,(size,size))
def noise(size,cells,seed):
    r=np.random.default_rng(seed).normal(size=(cells,cells)).astype(np.float32);n=cv2.resize(r,(size,size),interpolation=cv2.INTER_CUBIC);return n/n.std()
G=1024
sm=lambda a,g=G:cv2.resize(a,(g,g),interpolation=cv2.INTER_AREA)
col=f['col'];c1=sm(col);sp1=sm(f['spec'])
beardP=[(95,330),(185,340),(262,415),(335,462),(345,440),(400,405),(500,405),(555,440),(565,462),(638,415),(715,340),(800,330),(835,560),(815,690),(790,830),(640,850),(450,830),(260,850),(85,830),(65,690),(75,560)]
lipHSV=cv2.cvtColor(c1,cv2.COLOR_BGR2HSV)
lipP=poly([(340,500),(380,455),(450,432),(520,455),(560,500),(545,545),(500,572),(450,580),(395,572),(355,545)],G,5)
lip=np.clip((lipHSV[...,1]-.36)/.12,0,1)*np.clip(lipP*1.6,0,1);lip=cv2.GaussianBlur(cv2.morphologyEx(lip,cv2.MORPH_CLOSE,np.ones((25,25))),(0,0),2.5)
browP=np.maximum(poly([(200,190),(235,168),(330,168),(420,195),(440,222),(400,222),(300,212),(255,250),(200,255)],G,5),poly([(455,222),(475,185),(560,175),(665,168),(705,190),(705,255),(655,250),(600,212),(500,222)],G,5))
beard=poly(beardP,G,9)*(1-lip)
lidred=np.maximum(poly([(320,242),(362,242),(362,264),(320,264)],G,4),poly([(538,242),(580,242),(580,264),(538,264)],G,4))
bad=np.clip(np.maximum.reduce([beard*1.3,browP*1.4,lidred*1.3]),0,1)
# isolated dark marks (moles, scars) in kept skin -> removed so clients differ by procedural marks
L=c1.mean(2);lm=cv2.medianBlur((L*255).astype(np.uint8),31)/255.
bad=np.maximum(bad,cv2.GaussianBlur((np.abs(L-lm)>.075).astype(np.float32),(0,0),2)*2*(1-lip)).clip(0,1)
lipD=np.clip(cv2.GaussianBlur(cv2.dilate(lip,np.ones((31,31))),(0,0),4)*1.3,0,1)
low=pushpull(c1.astype(np.float32),(1-bad)*(1-lipD));lk=np.clip(lip*1.05,0,1)[...,None];low=low*(1-lk)+c1*lk;bad=np.maximum(bad,lipD*(1-lip))
low=np.maximum(low,0.02)
MS=np.median(low[340:470,280:360].reshape(-1,3),0)
def tame(a,k):
    r_=a/MS;l_=r_@np.array([.2,.5,.3]);c_=r_/l_[...,None];ex=np.clip(np.maximum(c_[...,0]-.97,1.02-c_[...,2]),0,.12)/.12
    c_=1+(c_-1)*(1-k*ex)[...,None];return (MS*l_[...,None]*c_).astype(np.float32)
low=low*(lk)+tame(low,.85)*(1-lk)
# natural mottling (haemoglobin/melanin) replaces lost variation
mot=sum(a*noise(G,c,i) for i,(a,c) in enumerate([(.5,14),(.6,40),(.6,110),(.45,300)]))*.5
hb=np.array([-.012,-.014,.004],np.float32);ml=np.array([-.02,-.013,-.008],np.float32)
low+=(bad*(1-lip)*mot*1.0)[...,None]*hb+(bad*(1-lip)*(.5*noise(G,60,9)+.5*noise(G,200,10)))[...,None]*ml*.55
clean=cv2.resize(low,(S,S),interpolation=cv2.INTER_CUBIC)
bB=cv2.resize(bad,(S,S))[...,None]
hfc=col-cv2.GaussianBlur(col,(0,0),14);hfl=hfc.mean(2,keepdims=True)
clean+=np.clip(hfl,-.05,.05)*(1-bB)*.6
disp=f['disp'];hp=disp-cv2.GaussianBlur(disp,(0,0),22);hp=cv2.GaussianBlur(hp,(0,0),1.1)
browK=cv2.resize(browP,(S,S));hp*=(1-.85*np.clip(browK*1.5,0,1))
clean*=(1+np.clip(cv2.GaussianBlur(disp,(0,0),1.2)-cv2.GaussianBlur(disp,(0,0),7),-.02,.02)*4)[...,None]
clean+=(rng.normal(size=(S,S,1)).astype(np.float32))*.006
clean=np.clip(clean,0,1)
cv2.imwrite(OUT+'face_albedo_4k.jpg',clean*255,[cv2.IMWRITE_JPEG_QUALITY,90])
# stubble: individual cut hairs drawn along the growth direction, density from the scan's own beard
dens=np.clip((.30-cv2.GaussianBlur(sp1,(0,0),9))/.24,0,1)*beard;dens*=np.clip(1-lip*3,0,1)
st=np.zeros((S,S),np.uint8);n=0
pts=rng.random((420000,2));dd=dens[(pts[:,1]*G).astype(int),(pts[:,0]*G).astype(int)]
for (x,y) in pts[rng.random(len(pts))<dd*.8]:
    ang=(x-.5)*.9+rng.normal()*.22;l=rng.uniform(1.5,5.5);X0,Y0=x*S,y*S
    cv2.line(st,(int(X0*8),int(Y0*8)),(int((X0+np.sin(ang)*l)*8),int((Y0+np.cos(ang)*l)*8)),int(rng.uniform(90,235)),1,cv2.LINE_AA,3);n+=1
print('stubble hairs',n)
lipB=cv2.resize(lip,(S,S))
cv2.imwrite(OUT+'face_masks_4k.jpg',np.dstack([np.clip(cv2.resize(cv2.GaussianBlur(browP,(0,0),6),(S,S)),0,1)*255,lipB*255,cv2.GaussianBlur(st,(0,0),.6)]),[cv2.IMWRITE_JPEG_QUALITY,88])
def nrm(hh,k):
    gx=cv2.Sobel(hh,cv2.CV_32F,1,0,ksize=3)/8;gy=cv2.Sobel(hh,cv2.CV_32F,0,1,ksize=3)/8
    nx=-gx*k;ny=gy*k;l=1/np.sqrt(1+nx*nx+ny*ny);return np.dstack([l*.5+.5,ny*l*.5+.5,nx*l*.5+.5])*255
cv2.imwrite(OUT+'face_normal_4k.jpg',nrm(hp,75),[cv2.IMWRITE_JPEG_QUALITY,92])
# back of head
hc=sm(h['col']);hm=sm(h['mask'].astype(np.float32)) if 0 else None
cl=cv2.GaussianBlur(h['col'],(0,0),3);cl=cv2.medianBlur((cl*255).astype(np.uint8),21).astype(np.float32)/255
cl=tame(np.maximum(cl,.02),.9)
cv2.imwrite(OUT+'head_albedo_2k.jpg',np.clip(cl+(h['col']-cv2.GaussianBlur(h['col'],(0,0),6))*.4,0,1)*255,[cv2.IMWRITE_JPEG_QUALITY,88])
hd=h['disp'];cv2.imwrite(OUT+'head_normal_2k.jpg',nrm(cv2.GaussianBlur(hd-cv2.GaussianBlur(hd,(0,0),14),(0,0),1),40),[cv2.IMWRITE_JPEG_QUALITY,88])
# AO + thickness on neutral mesh
F0=tri(q);V0=v[:len(X)];Nn=vnormals(V0,F0)
@nb.njit(parallel=True,fastmath=True)
def rays(V,Nn,idx,F,nd,seed,inward):
    out=np.zeros(len(V));A=V[F[:,0]];E0=V[F[:,1]]-A;E1=V[F[:,2]]-A
    for k in nb.prange(len(idx)):
        i=idx[k];n=Nn[i]*(-1. if inward else 1.);o=V[i]+n*.03;acc=0.
        for r in range(nd):
            u=(r+.5)/nd;ph=2.399963*r+k*.7;s=np.sqrt(u);cz=np.sqrt(1-u)
            if inward: s*=.75;cz=np.sqrt(1-s*s)
            t=np.array([0.,1.,0.]) if abs(n[0])>.7 else np.array([1.,0.,0.])
            b=np.array([n[1]*t[2]-n[2]*t[1],n[2]*t[0]-n[0]*t[2],n[0]*t[1]-n[1]*t[0]]);b/=np.sqrt((b*b).sum())
            c0=n[1]*b[2]-n[2]*b[1];c1=n[2]*b[0]-n[0]*b[2];c2=n[0]*b[1]-n[1]*b[0]
            dx=s*np.cos(ph)*b[0]+s*np.sin(ph)*c0+cz*n[0];dy=s*np.cos(ph)*b[1]+s*np.sin(ph)*c1+cz*n[1];dz=s*np.cos(ph)*b[2]+s*np.sin(ph)*c2+cz*n[2]
            best=12.
            for j in range(len(F)):
                px=dy*E1[j,2]-dz*E1[j,1];py=dz*E1[j,0]-dx*E1[j,2];pz=dx*E1[j,1]-dy*E1[j,0]
                det=E0[j,0]*px+E0[j,1]*py+E0[j,2]*pz
                if abs(det)<1e-10: continue
                iv=1/det;tx=o[0]-A[j,0];ty=o[1]-A[j,1];tz=o[2]-A[j,2]
                uu=(tx*px+ty*py+tz*pz)*iv
                if uu<0 or uu>1: continue
                qx=ty*E0[j,2]-tz*E0[j,1];qy=tz*E0[j,0]-tx*E0[j,2];qz=tx*E0[j,1]-ty*E0[j,0]
                w=(dx*qx+dy*qy+dz*qz)*iv
                if w<0 or uu+w>1: continue
                tt=(E1[j,0]*qx+E1[j,1]*qy+E1[j,2]*qz)*iv
                if tt>1e-3 and tt<best: best=tt
            acc+=min(best/12.,1.) if inward else min(1.,best/6.)
        out[i]=acc/nd
    return out
idx=np.unique(F0)
import time;t=time.time()

if os.path.exists('/tmp/ao.npz'): _z=np.load('/tmp/ao.npz');ao,th=_z['ao'],_z['th']
else: ao=rays(V0,Nn,idx,F0,72,0,False);th=rays(V0,Nn,idx,F0,28,0,True);np.savez('/tmp/ao.npz',ao=ao,th=th)

for t_,nm in ((f,'face'),(h,'head')):
    tv,T,B,m=t_['tv'],t_['T'],t_['B'],t_['mask']
    g=lambda a:fill((a[tv[T]]*B).sum(2).astype(np.float32),m)
    a_=np.clip(g(ao),0,1);tt=np.exp(-g(th)*12/1.1);s_=sm(t_['spec'],1024)
    if nm=='face':
        s_=pushpull(np.repeat(s_[...,None],3,2),1-np.clip(beard*1.3+browP*1.4+lipP,0,1))[...,0]
    cv2.imwrite(OUT+nm+'_aux_1k.jpg',np.dstack([tt*255,np.clip(s_,0,1)*255,cv2.GaussianBlur(a_,(0,0),1.2)*255]),[cv2.IMWRITE_JPEG_QUALITY,92])
# tiling micro skin: polygonal furrows + pores (1024 px = 14 mm)
M=1024
def cells(n,seed,jit=.9):
    r=np.random.default_rng(seed);g=(np.stack(np.meshgrid(np.arange(n),np.arange(n)),-1).reshape(-1,2)+.5+(r.random((n*n,2))-.5)*jit)/n
    t=cKDTree(np.concatenate([g+[a,b] for a in(-1,0,1) for b in(-1,0,1)]))
    y,x=np.mgrid[0:M,0:M]/M;return t.query(np.c_[x.ravel(),y.ravel()],k=2)[0].reshape(M,M,2)*n
def wblur(a,s): return ndi.gaussian_filter(a,s,mode='wrap')
def tn(c,seed):
    r=np.random.default_rng(seed).normal(size=(c,c));return ndi.zoom(np.tile(r,(3,3)),M/c,order=3,mode='wrap',grid_mode=True)[M:2*M,M:2*M]
y,x=np.mgrid[0:M,0:M];wx=tn(12,1)*6;wy=tn(12,2)*6
def warp(a): return ndi.map_coordinates(a,[(y+wy)%M,(x+wx)%M],order=1,mode='wrap')
A_=cells(34,3);B_=cells(15,4);C_=cells(17,5,1.)
fur=1-np.clip((A_[...,1]-A_[...,0])/.28,0,1);fur2=1-np.clip((B_[...,1]-B_[...,0])/.16,0,1)
pore=np.exp(-(C_[...,0]/.135)**2)*(0.55+.45*np.clip(tn(17,6),-1,1));bump=np.exp(-(C_[...,0]/.42)**2)*.35
hh=warp(-.3*fur**2-.3*fur2**1.6)+warp(-1.25*pore+bump)+.10*tn(128,7)+.12*tn(48,8)
hh=wblur(hh,1.5)
gx=(np.roll(hh,-1,1)-np.roll(hh,1,1))/2;gy=(np.roll(hh,-1,0)-np.roll(hh,1,0))/2
k=5.;l=1/np.sqrt(1+(k*gx)**2+(k*gy)**2)
cav=np.clip(.62+hh*.42,0,1)
cv2.imwrite(OUT+'skin_micro_1k.png',np.dstack([cav*255,(k*gy*l*.5+.5)*255,(-k*gx*l*.5+.5)*255]).astype(np.uint8))
