# Dynamic wrinkle furrow atlas in face UV space. R forehead, G crow's feet + under eye, B glabella + nose + nasolabial
from common import *
import cv2
S=1024;R=np.random.default_rng(4);ch=[np.zeros((S,S),np.float32) for _ in range(3)]
def furrow(c,pts,w,a):
    pts=np.array(pts,float)*S;t=np.linspace(0,1,len(pts));q=np.linspace(0,1,160);x=np.interp(q,t,pts[:,0]);y=np.interp(q,t,pts[:,1])
    k=np.hanning(41);k/=k.sum();sm=lambda v:np.convolve(np.pad(v,20,mode='edge'),k,'valid');x=sm(x);y=sm(y)
    n=sm(R.normal(size=160))*5;y=y+n*.8;x=x+sm(R.normal(size=160))*3
    m=np.zeros((S,S),np.float32)
    for i in range(159):
        e=np.sin(np.pi*min(1,max(0,q[i])))**.6*a*(.75+.25*np.sin(i*.045+n[i]));z=np.zeros((S,S),np.float32) if 0 else m
        y0,y1,x0,x1=[int(v) for v in(max(0,y[i]-4*w),min(S,y[i]+4*w+1),max(0,x[i]-4*w),min(S,x[i]+4*w+1))]
        yy,xx=np.mgrid[y0:y1,x0:x1];g=e*np.exp(-((xx-x[i])**2+(yy-y[i])**2)/(2*w*w));m[y0:y1,x0:x1]=np.maximum(m[y0:y1,x0:x1],g)
    np.maximum(ch[c],m,out=ch[c])
for i,v in enumerate([.098,.116,.133,.149,.163]):
    furrow(0,[(.24+.03*R.random(),v+.012),(.36,v-.004),(.5,v+.006),(.64,v-.004),(.76-.03*R.random(),v+.012)],3.6,[.7,1,.95,.8,.5][i])
for s in(0,1):
    X=lambda u:1-u if s else u
    for a,l in((-.62,.055),(-.3,.075),(-.02,.085),(.28,.075),(.6,.055)):
        x0,y0=.262,.279+.012*a*2;furrow(1,[(X(x0),y0),(X(x0-l*.5*np.cos(a)),y0+l*.5*np.sin(a)*1.1),(X(x0-l*np.cos(a)),y0+l*np.sin(a)*1.25)],2.7,.95)
    for k in range(3): furrow(1,[(X(.40),.300+.007*k),(X(.345),.316+.0095*k),(X(.275),.303+.009*k)],2.3,.55-.1*k)
    furrow(2,[(X(.478),.232),(X(.474),.212),(X(.470),.186)],4,1);furrow(2,[(X(.490),.226),(X(.489),.205)],3,.5)
    for k in range(3): furrow(2,[(X(.468),.268+.014*k),(X(.452),.277+.016*k),(X(.436),.292+.018*k)],2.4,.7)
    furrow(2,[(X(.393),.425),(X(.368),.455),(X(.350),.495),(X(.345),.53)],6,.8)
im=np.dstack([cv2.GaussianBlur(c,(0,0),.9) for c in ch[::-1]]);cv2.imwrite('../assets/wrinkles_1k.png',(np.clip(im,0,1)*255).astype(np.uint8))
