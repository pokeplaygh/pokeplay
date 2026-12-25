import pngio, pickle, collections, hashlib, time
t=time.time()
w,h,g=pngio.load("g.png"); print("ground",w,h,round(time.time()-t,1))
w2,h2,u=pngio.load("u.png"); print("upper",w2,h2,round(time.time()-t,1))
pickle.dump((w,h,g,u),open("img.pkl","wb"))
TW,TH=w//32,h//32
def grid(rows):
    return [[hashlib.md5(pngio.tile(rows,x,y)).hexdigest()[:8] for x in range(TW)] for y in range(TH)]
G=grid(g); U=grid(u)
cg=collections.Counter(v for r in G for v in r); cu=collections.Counter(v for r in U for v in r)
print("distinct ground tiles",len(cg),"upper",len(cu)); print(cg.most_common(12)); print(cu.most_common(8))
sym={k:c for (k,_),c in zip(cg.most_common(60),"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")}
for r in G: print("".join(sym.get(v,".") for v in r))
print()
sym2={k:c for (k,_),c in zip(cu.most_common(40),"_abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNO")}
for r in U: print("".join(sym2.get(v,"#") for v in r))
pickle.dump((G,U),open("grid.pkl","wb"))
