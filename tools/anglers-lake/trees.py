import pngio, pickle, hashlib
w,h,g,u=pickle.load(open("img.pkl","rb"))
G,U=pickle.load(open("grid.pkl","rb"))
TW,TH=w//32,h//32
def find(grid,hx): 
    return [(x,y) for y in range(TH) for x in range(TW) if grid[y][x]==hx]
GRASS=pngio.tile(g,*find(G,"ee2255b8")[0])
# the sprite: 96x128 RGBA, rows 0-1 from the upper layer, rows 2-3 from the ground (grass masked out)
S=[bytearray(96*4) for _ in range(128)]
def blit_tile(src,tx,ty,sx,sy,mask_grass):
    for y in range(32):
        row=src[ty*32+y]
        for x in range(32):
            px=bytes(row[(tx*32+x)*4:(tx*32+x)*4+4])
            if mask_grass and px==GRASS[(y*32+x)*4:(y*32+x)*4+4]: px=b"\0\0\0\0"
            S[sy*32+y][(sx*32+x)*4:(sx*32+x)*4+4]=px
for i in range(3):
    blit_tile(u,19+i,23,i,0,False); blit_tile(u,43+i,17,i,1,False)
    blit_tile(g,25+i,2,i,2,True);  blit_tile(g,25+i,3,i,3,True)
pickle.dump((S,GRASS),open("sprite.pkl","wb"))
pngio.save("sprite.png",96*4,128*4,[bytearray(b"".join((bytes(r[4*x:4*x+4]) if r[4*x+3] else b"\xff\x00\xff\xff")*4 for x in range(96))) for r in S for _ in range(4)])
# detect: the sprite's top tile row (upper layer) is never covered by a later tree
top=[(x,y,bytes(S[y][4*x:4*x+4])) for y in range(32) for x in range(96) if S[y][4*x+3]]
print("top-row pixels",len(top))
found=[]
for ay in range(TH):
    for ax in range(-2,TW):
        ok=True; seen=0
        for x,y,px in top:
            X=ax*32+x; Y=ay*32+y
            if X<0 or X>=w: continue
            seen+=1
            if bytes(u[Y][4*X:4*X+4])!=px: ok=False; break
        if ok and seen>200: found.append((ax,ay))
print("trees found",len(found))
pickle.dump(found,open("trees.pkl","wb"))
grid=[["." for _ in range(TW+2)] for _ in range(TH)]
for ax,ay in found: grid[ay][ax+2]="T"
for r in grid: print("".join(r))
