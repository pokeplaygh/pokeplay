import pickle
S,GRASS=pickle.load(open("sprite.pkl","rb"))
# per sprite row: list of (x, rgba) runs, split in ground (all rows) and upper (rows 0-63)
RUNS=[]
for y in range(128):
    runs=[]; x=0
    while x<96:
        if S[y][4*x+3]:
            x0=x
            while x<96 and S[y][4*x+3]: x+=1
            runs.append((x0,bytes(S[y][4*x0:4*x])))
        else: x+=1
    RUNS.append(runs)
# the root tips at a sprite's sides belong to its neighbours in the same row: left out where there is none
def variant(left,right):
    out=[]
    for y in range(128):
        runs=[]
        for x0,data in RUNS[y]:
            if 64<=y<80:
                a=x0 if left else max(x0,6); b=x0+len(data)//4 if right else min(x0+len(data)//4,88)
                if a<b: runs.append((a,data[(a-x0)*4:(b-x0)*4]))
            else: runs.append((x0,data))
        out.append(runs)
    return out
VAR={(l,r):variant(l,r) for l in (False,True) for r in (False,True)}
def draw(g,u,W,H,ax,ay,ox=0,oy=0,RUNS=RUNS):
    """Draw one tree with its top-left tile at (ax,ay); ground gets all of it, upper the top two tile rows."""
    X0=(ax+ox)*32; Y0=(ay+oy)*32
    for y in range(128):
        Y=Y0+y
        if Y<0 or Y>=H: continue
        for x0,data in RUNS[y]:
            a=X0+x0; b=a+len(data)//4; d=data
            if a<0: d=d[-a*4:]; a=0
            if b>W: d=d[:(W-a)*4]; b=W
            if a>=b: continue
            g[Y][4*a:4*b]=d
            if y<64: u[Y][4*a:4*b]=d
def order(trees): return sorted(trees,key=lambda t:(t[1],t[0]))
