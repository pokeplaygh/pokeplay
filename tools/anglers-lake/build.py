import pickle, pngio, render, json, sys
w,h,g,u=pickle.load(open("img.pkl","rb")); S,GRASS=pickle.load(open("sprite.pkl","rb"))
OW,OH=60,38
L,T,B=4,7,7
NW,NH=OW+L,OH+T+B
PW,PH=NW*32,NH*32
def lat(ax,ay): return ax%3==(1 if ay%2==0 else 2)

# ---------- every tree of the original picture (found by its uncovered top row), plus the ones that
# ---------- stand outside the old picture's edge and only reach into it
top=[(x,y,bytes(S[y][4*x:4*x+4])) for y in range(32) for x in range(96) if S[y][4*x+3]]
def seen_at(ax,ay):
    n=0
    for x,y,px in top:
        X=ax*32+x; Y=ay*32+y
        if X<0 or X>=w or Y<0 or Y>=h: continue
        if bytes(u[Y][4*X:4*X+4])!=px: return -1
        n+=1
    return n
OLD=set()
for ay in range(OH):
    for ax in range(-2,OW):
        if seen_at(ax,ay)>=24: OLD.add((ax,ay))
for ay in (-3,-2,-1):
    for ax in range(-2,OW+1):
        if lat(ax,ay): OLD.add((ax,ay))

# ---------- which old trees stay, and the new ones
def keep(ax,ay):
    if ay<=1 and 9<=ax<=44: return False                      # the north field
    if ax<=5: return False                                     # the west strip (and the old border, redrawn below)
    if ax<=10 and (ay<8 or ay>22): return False                # ...opening onto the cabin and the south-west corner
    if ax<=14 and ay>=30: return False
    if 15<=ax<=31 and ay>=25: return False                     # the south field (the trees along the bank stay)
    if 32<=ax<=48 and ay>=35: return False
    return True
KEEP={t for t in OLD if keep(*t)}
NEW=set()
for ay in range(-T-3,OH+B+1):
    for ax in range(-L-3,OW+1):
        if not lat(ax,ay): continue
        border = ay<=-6 or ax<=-1 or ay>=39
        if ay>=36 and ax>=48: border=False                     # the cliff runs to the bottom edge
        topright = ax>=45 and ay<=-1
        if border or topright: NEW.add((ax,ay))
# a few single trees so the new fields are not bare
for t in [(13,-3),(22,-2),(31,-3),(39,-2),(2,12),(2,27),(12,36),(24,29),(27,34),(20,33)]: NEW.add(t)
for ay in range(39,OH+B+1): NEW.add((47,ay))                 # no gap between the forest and the cliff
FINAL=KEEP|NEW
print("old",len(OLD),"kept",len(KEEP),"new",len(NEW))

def blank(fill):
    return [bytearray(fill*NW) if fill else bytearray(PW*4) for _ in range(PH)]
def grass_canvas():
    rows=[]
    for y in range(PH):
        rows.append(bytearray(GRASS[(y%32)*128:(y%32)*128+128]*NW))
    return rows
def draw_all(trees,base,alone=False):
    G2=[bytearray(r) for r in base]; U2=[bytearray(PW*4) for _ in range(PH)]
    ts=set(trees)
    for ax,ay in render.order(trees):
        v=render.VAR[((ax-3,ay) in ts,(ax+3,ay) in ts)] if alone else render.RUNS
        render.draw(G2,U2,PW,PH,ax,ay,L,T,v)
    return G2,U2
base=grass_canvas()
# the cliff continues below the old bottom edge
for ny in range(OH+T,NH):
    for ox_ in range(50,60):
        pngio.put(base,ox_+L,ny,pngio.tile(g,ox_,37))
Ag,Au=draw_all(OLD,base)
Bg,Bu=draw_all(FINAL,base,True)
Fg=[bytearray(r) for r in Bg]; Fu=[bytearray(r) for r in Bu]
kept_px=0
for y in range(h):
    Y=y+T*32; og=g[y]; ou=u[y]; ag=Ag[Y]; au=Au[Y]; fg=Fg[Y]; fu=Fu[Y]; off=L*32*4
    if og!=ag[off:off+w*4]:
        for x in range(w):
            if og[4*x:4*x+4]!=ag[off+4*x:off+4*x+4]: fg[off+4*x:off+4*x+4]=og[4*x:4*x+4]; kept_px+=1
    if ou!=au[off:off+w*4]:
        for x in range(w):
            if ou[4*x:4*x+4]!=au[off+4*x:off+4*x+4]: fu[off+4*x:off+4*x+4]=ou[4*x:4*x+4]
print("pixels kept from the original (not forest or grass):",kept_px)
pickle.dump((Fg,Fu,sorted(FINAL),sorted(OLD)),open("stage1.pkl","wb"))

# ---------- stage 2: stray root and shadow bits of removed trees ----------
PAL=set()
for r in S:
    for x in range(96):
        if r[4*x+3]: PAL.add(bytes(r[4*x:4*x+4]))
REMOVED=OLD-FINAL
inbox=[bytearray(PW) for _ in range(PH)]   # 1 = inside the (widened) box of a removed tree
for ax,ay in REMOVED:
    x0=max(0,(ax+L-1)*32); x1=min(PW,(ax+L+4)*32)
    for Y in range(max(0,(ay+T)*32),min(PH,(ay+T+5)*32)): inbox[Y][x0:x1]=b"\1"*(x1-x0)
def cleanup(F,Bl,orig,Al,name,empty):
    D=[bytearray(PW) for _ in range(PH)]   # 1 = a pixel taken from the original
    off=L*32
    for y in range(h):
        Y=y+T*32; o=orig[y]; a=Al[Y]
        if o==a[off*4:off*4+w*4]: continue
        d=D[Y]
        for x in range(w):
            if o[4*x:4*x+4]!=a[(off+x)*4:(off+x)*4+4]: d[off+x]=1
    done=0; comps=0
    for Y0 in range(PH):
        row=D[Y0]; X0=row.find(1)
        while X0!=-1:
            stack=[(X0,Y0)]; D[Y0][X0]=2; comp=[]; ok=True
            while stack:
                X,Y=stack.pop(); comp.append((X,Y))
                if len(comp)>900: ok=False
                if ok:
                    px=bytes(F[Y][4*X:4*X+4])
                    if not inbox[Y][X] or (px[3] and px[0]>190 and px[2]>120): ok=False   # outside a removed tree, or flower-coloured
                for X2,Y2 in ((X+1,Y),(X-1,Y),(X,Y+1),(X,Y-1)):
                    if 0<=X2<PW and 0<=Y2<PH and D[Y2][X2]==1: D[Y2][X2]=2; stack.append((X2,Y2))
            if ok:
                comps+=1
                for X,Y in comp:
                    F[Y][4*X:4*X+4]=Bl[Y][4*X:4*X+4]; done+=1
            X0=row.find(1,X0+1)
    print(name,"stray bits removed:",comps,"pixels:",done)
cleanup(Fg,Bg,g,Ag,"ground",False)
# what is still left: small dark specks lying alone on open grass (never flowers)
def specks():
    off=L*32; D=[bytearray(PW) for _ in range(PH)]
    def gr(X,Y): return GRASS[((Y%32)*32+X%32)*4:((Y%32)*32+X%32)*4+4]
    for y in range(h):
        Y=y+T*32; o=g[y]; a=Ag[Y]; f=Fg[Y]
        if o==a[off*4:off*4+w*4]: continue
        for x in range(w):
            X=off+x
            if o[4*x:4*x+4]!=a[X*4:X*4+4] and f[4*X:4*X+4]==o[4*x:4*x+4] and f[4*X:4*X+4]!=gr(X,Y): D[Y][X]=1
    n=0; px_n=0
    for Y0 in range(PH):
        X0=D[Y0].find(1)
        while X0!=-1:
            st=[(X0,Y0)]; D[Y0][X0]=2; comp=[]; ok=True
            while st:
                X,Y=st.pop(); comp.append((X,Y))
                if len(comp)>400: ok=False
                p=Fg[Y]
                if p[4*X]>190 and p[4*X+2]>120: ok=False
                for X2,Y2 in ((X+1,Y),(X-1,Y),(X,Y+1),(X,Y-1)):
                    if not (0<=X2<PW and 0<=Y2<PH): continue
                    if D[Y2][X2]==1: D[Y2][X2]=2; st.append((X2,Y2))
                    elif D[Y2][X2]==0 and Fg[Y2][4*X2:4*X2+4]!=gr(X2,Y2) and Fu[Y2][4*X2+3]==0: ok=False   # touches something that is not grass
            if ok:
                n+=1
                for X,Y in comp: Fg[Y][4*X:4*X+4]=gr(X,Y); px_n+=1
            X0=D[Y0].find(1,X0+1)
    print("lone specks removed:",n,"pixels:",px_n)
specks()
cleanup(Fu,Bu,u,Au,"upper",True)

# ---------- stage 3: the island, and the middle pier reaching it ----------
def tl(x,y): return pngio.tile(g,x,y)
def mirror(t): return b"".join(b"".join(t[(y*32+31-x)*4:(y*32+32-x)*4] for x in range(32)) for y in range(32))
WATER=tl(24,6); V=tl(28,24); K=tl(26,4); Y_=tl(19,7); NE=tl(19,22); SE=tl(19,11); SW=tl(37,5)
IX0,IX1,IY0,IY1=27,36,11,16      # old-picture tiles: the island's outer ring
def put(x,y,t):
    pngio.put(Fg,x+L,y+T,t); pngio.put(Fu,x+L,y+T,bytes(4096))
for x in range(IX0+1,IX1):
    put(x,IY0,V); put(x,IY1,K)
    for y in range(IY0+1,IY1): put(x,y,GRASS)
for y in range(IY0+1,IY1): put(IX0,y,mirror(Y_)); put(IX1,y,Y_)
put(IX1,IY0,NE); put(IX0,IY0,mirror(NE)); put(IX1,IY1,SE); put(IX0,IY1,SW)
PIER=[tl(31,20),tl(32,20),tl(33,20)]
for y in range(IY1,19):
    for i in range(3): put(31+i,y,PIER[i])
# flowers on the island and in the new fields: blocks copied from the old picture
def copy_block(sx,sy,wd,ht,dx,dy):
    for j in range(ht):
        for i in range(wd): put(dx+i,dy+j,tl(sx+i,sy+j))
# ---------- stage 3b: a small pond in the north-west field (2026-12-24) ----------
_e=tl(41,23); EAST=b"".join(_e[yy*128:yy*128+88]+GRASS[yy*128+88:yy*128+128] for yy in range(32))   # the shore only: a tree's shadow lies on the rest
PX0,PX1,PY0,PY1=3,8,-1,3         # old-picture tiles: the pond's outer ring (its shore)
for x in range(PX0+1,PX1):
    put(x,PY0,tl(20,5)); put(x,PY1,V)
    for y in range(PY0+1,PY1): put(x,y,WATER)
for y in range(PY0+1,PY1): put(PX0,y,tl(19,6)); put(PX1,y,EAST)
put(PX0,PY0,tl(19,5)); put(PX1,PY0,mirror(tl(19,5))); put(PX1,PY1,tl(41,24)); put(PX0,PY1,mirror(tl(41,24)))
put(6,1,tl(43,8))                # a lily pad
# two shadow specks of a tree that is gone, left of the green cabin
for ty in (4,5):
    for yy in range(32):
        row=Fg[(ty+T)*32+yy]; X0=(10+L)*32
        row[X0*4:(X0+30)*4]=GRASS[yy*128:yy*128+30*4]
pickle.dump((Fg,Fu,sorted(FINAL),sorted(OLD)),open("stage3.pkl","wb"))

# ---------- stage 4: where trainers can walk ----------
old=json.load(open("old.json",encoding="utf8")); OC=old["collision1"]
def blocked_by(trees):
    b=set()
    for ax,ay in trees:
        for i in range(3): b.add((ax+i,ay+2))
    return b
BO=blocked_by(OLD); BN=blocked_by(FINAL)
def plain(nx,ny):
    t=pngio.tile(Fg,nx,ny); same=sum(1 for i in range(0,4096,4) if t[i:i+4]==GRASS[i:i+4])
    return same>=870   # 85% plain grass: a shadow may fall on it
NC=[[0]*NW for _ in range(NH)]
for ny in range(NH):
    for nx in range(NW):
        x,y=nx-L,ny-T
        inold=0<=x<OW and 0<=y<OH
        if inold:
            v=OC[y][x]
            if v==1 and (x,y) in BO: v=1 if (x,y) in BN else (0 if plain(nx,ny) else 1)
            elif v==1 and x<=9 and plain(nx,ny): v=0     # old forest floor that is open grass now
            elif v==0 and (x,y) in BN: v=1
        else:
            v=1 if (x,y) in BN else 0
            if y>=OH and x>=50: v=1                      # the cliff
        if nx in (0,NW-1) or ny in (0,NH-1): v=1 if v!=2 else 2
        NC[ny][nx]=v
for y in range(IY0,IY1+1):
    for x in range(IX0,IX1+1):
        NC[y+T][x+L]=0 if (IX0<x<IX1 and IY0<y<IY1) else 2
for y in range(IY1,19):
    for i in range(3): NC[y+T][31+i+L]=0
for y in range(PY0,PY1+1):
    for x in range(PX0,PX1+1): NC[y+T][x+L]=2
ARR=(32+L,27+T)
seen={ARR}; q=[ARR]
while q:
    x,y=q.pop()
    for x2,y2 in ((x+1,y),(x-1,y),(x,y+1),(x,y-1)):
        if 0<=x2<NW and 0<=y2<NH and (x2,y2) not in seen and NC[y2][x2] in (0,4): seen.add((x2,y2)); q.append((x2,y2))
walk=sum(1 for r in NC for v in r if v==0)
oldwalk=sum(1 for r in OC for v in r if v==0)
print("walkable tiles: old",oldwalk,"new",walk,"reachable from the arrival point",len(seen))
for ny in range(NH):
    print("".join(("@" if (nx,ny)==ARR else "." if (v==0 and (nx,ny) in seen) else "?" if v==0 else "~" if v==2 else "=" if v==4 else "#") for nx,v in enumerate(NC[ny])))
pickle.dump((Fg,Fu,NC),open("final.pkl","wb"))

# ---------- the files ----------
import os, time
os.makedirs("out",exist_ok=True)
pngio.save("out/1_0.png",PW,PH,Fg); pngio.save("out/2_0.png",PW,PH,Fu)
new=dict(old); new["width"]=NW; new["height"]=NH; new["texCols"]=1; new["texRows"]=1; new["collision1"]=NC
new["npcs"]=[dict(n,x=n["x"]+L,y=n["y"]+T) for n in old["npcs"]]
new["texVersion"]=int(time.time())
json.dump(new,open("out/map.json","w",encoding="utf8"))
print("npcs",[(n["name"],n["x"],n["y"]) for n in new["npcs"]],"arrive",ARR,"size",NW,NH)
rows=[]
for y in range(0,PH,2):
    gg=Fg[y]; uu=Fu[y]; r=bytearray()
    for x in range(0,PW,2): r+=(uu[4*x:4*x+4] if uu[4*x+3] else gg[4*x:4*x+4])
    rows.append(r)
pngio.save("out/preview.png",PW//2,PH//2,rows)
