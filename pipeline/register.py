# Non-rigid registration: ICT-FaceKit topology -> Lee Perry-Smith scan (closed eyes)
from common import *
import scipy.sparse as sp, scipy.sparse.linalg as sl
from scipy.spatial import cKDTree
import cv2
d=ict();v=d['v']+d['d_eyeBlink_L']+d['d_eyeBlink_R'];q=d['q'][:11144]
P,N,U,F=lps();S=1400
f=tri(q);nv=f.max()+1;v0=v[:nv].copy()
_,T,B=shot(P,F,S,c=np.array([0,1.2,0]),s=S/4.6)
_,Ti,Bi=shot(v0,f,S,c=np.array([0,0,0]),s=S/26)
lp=lambda x,y:(P[F[T[y,x]]]*B[y,x][:,None]).sum(0)
L=[1225,1888,1052,367,1719,1722,2199,1447,966,3661,4390,3927,3924,2608,3272,4088,3443,268,493,1914,2044,1401,3615,4240,4114,2734,2509,978,4527,4942,4857,1140,2075,1147,4269,3360,1507,1542,1537,1528,1518,1511,3742,3751,3756,3721,3725,3732,5708,5695,2081,0,4275,6200,6213,6346,6461,5518,5957,5841,5702,5711,5533,6216,6207,6470,5517,5966]
K={36:(390,563),39:(578,547),42:(767,549),45:(943,567),37:(430,577),41:(430,579),38:(515,569),40:(515,571),47:(822,569),43:(822,567),44:(900,575),46:(900,577),
27:(671,520),30:(669,715),33:(672,785),31:(598,797),35:(742,797),48:(554,946),54:(803,941),51:(672,891),57:(680,982),49:(600,903),53:(752,903),59:(600,968),55:(760,966),62:(675,928),66:(675,932),8:(675,1240),
17:(322,520),19:(440,428),21:(597,455),22:(720,458),24:(890,440),26:(998,520)}
src=[];tgt=[];w=[]
for k,(x,y) in K.items(): src.append(L[k]);tgt.append(lp(x,y));w.append(.4 if 17<=k<=26 or k==8 else 1.5)
for (a,b),(x,y) in {(235,512):(178,506),(1165,512):(1176,502),(316,800):(230,862),(1085,800):(1110,862),(212,570):(129,600),(1190,570):(1219,610)}.items():
    t=f[Ti[b,a]];src.append(t[np.argmax(Bi[b,a])]);tgt.append(lp(x,y));w.append(1.)
src=np.array(src);tgt=np.array(tgt);w=np.array(w)
# similarity
a=v0[src];ma,mb=a.mean(0),tgt.mean(0);H=((a-ma)*w[:,None]).T@(tgt-mb);u,s,vt=np.linalg.svd(H);R=(vt.T@np.diag([1,1,np.sign(np.linalg.det(vt.T@u.T))])@u.T)
sc=s.sum()/(w[:,None]*(a-ma)**2).sum();X=((v0-ma)@R.T)*sc+mb
print('scale',sc,'lm rms',np.sqrt(((X[src]-tgt)**2).sum(1).mean()))
E_=np.unique(np.sort(np.concatenate([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]),axis=1),axis=0)
A_=sp.coo_matrix((np.ones(len(E_)),(E_[:,0],E_[:,1])),(nv,nv));A_=(A_+A_.T).tocsr()
Lap=sp.diags(np.ones(nv))-sp.diags(1/np.maximum(1,np.asarray(A_.sum(1)).ravel()))@A_
G=sp.coo_matrix((np.r_[np.ones(len(E_)),-np.ones(len(E_))],(np.r_[np.arange(len(E_)),np.arange(len(E_))],np.r_[E_[:,0],E_[:,1]])),(len(E_),nv)).tocsr()
used=np.zeros(nv,bool);used[np.unique(f)]=1
# dense target cloud
rng=np.random.default_rng(0)
ar=np.linalg.norm(np.cross(P[F[:,1]]-P[F[:,0]],P[F[:,2]]-P[F[:,0]]),axis=1);ti=np.concatenate([np.repeat(np.arange(len(F)),6),rng.choice(len(F),300000,p=ar/ar.sum())])
r=rng.random((len(ti),2));m=r.sum(1)>1;r[m]=1-r[m];b=np.c_[1-r.sum(1),r]
C=(P[F[ti]]*b[...,None]).sum(1);CN=vnormals(P,F);CN=(CN[F[ti]]*b[...,None]).sum(1);CN/=np.linalg.norm(CN,axis=1,keepdims=True)
tree=cKDTree(C)
X0=X.copy();D=np.zeros_like(X)
S_l=sp.coo_matrix((w,(np.arange(len(src)),src)),(len(src),nv)).tocsr()
for it in range(45):
    st=30*(.8**it)+.12
    n=vnormals(X,f);wt=np.zeros(nv);tp=X.copy()
    if it>4:
        dd,ii=tree.query(X,k=12)
        dt=(CN[ii]*n[:,None]).sum(2);cost=dd+np.where(dt>.55,0,9);j=cost.argmin(1);g=np.arange(nv)
        ok=(cost[g,j]<.35)&used;wt[ok]=.6;tp=C[ii[g,j]]
    W=sp.diags(wt);lw=3. if it<25 else .6
    M=st*(Lap.T@Lap)+.05*st*(G.T@G)+W@W+lw*(S_l.T@S_l)+1e-6*sp.eye(nv)
    rhs=(W@W)@(tp-X0)+lw*(S_l.T@(w[:,None]*(tgt-X0[src])))
    lu=sl.splu(M.tocsc());D=lu.solve(rhs);X=X0+D
dd,ii=tree.query(X);print('final mean dist',dd[used].mean(),'lm',np.sqrt(((X[src]-tgt)**2).sum(1).mean()))
np.savez('/tmp/reg.npz',X=X,C=C,CN=CN,ti=ti,b=b)
c=cv2.imread(A+'lps/Map-COL.jpg')
im,_,_=shot(X,f,1200,c=np.array([0,1.2,0]),s=1200/4.6)
u=(U[F[ti]]*b[...,None]).sum(1)[ii]
im2,_,_=shot(v0,f,1200,c=np.array([0,-1,0]),s=1200/26,tex=c,uv=u)
cv2.imwrite('/tmp/r.png',np.hstack([im,im2]))
