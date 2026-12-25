import zlib, struct
def load(path):
    d=open(path,"rb").read(); assert d[:8]==b"\x89PNG\r\n\x1a\n"
    p=8; chunks=[]; idat=b""; plte=None; trns=None
    while p<len(d):
        n,=struct.unpack(">I",d[p:p+4]); t=d[p+4:p+8]; body=d[p+8:p+8+n]; p+=12+n
        if t==b"IHDR": w,h,bd,ct,_,_,il=struct.unpack(">IIBBBBB",body)
        elif t==b"IDAT": idat+=body
        elif t==b"PLTE": plte=body
        elif t==b"tRNS": trns=body
    assert bd==8 and il==0,(bd,il)
    ch={6:4,2:3,3:1,0:1,4:2}[ct]; raw=zlib.decompress(idat); stride=w*ch
    rows=[]; prev=bytearray(stride); q=0
    for y in range(h):
        f=raw[q]; cur=bytearray(raw[q+1:q+1+stride]); q+=1+stride
        if f==1:
            for i in range(ch,stride): cur[i]=(cur[i]+cur[i-ch])&255
        elif f==2:
            for i in range(stride): cur[i]=(cur[i]+prev[i])&255
        elif f==3:
            for i in range(stride): cur[i]=(cur[i]+(((cur[i-ch] if i>=ch else 0)+prev[i])>>1))&255
        elif f==4:
            for i in range(stride):
                a=cur[i-ch] if i>=ch else 0; b=prev[i]; c=prev[i-ch] if i>=ch else 0
                pa=abs(b-c); pb=abs(a-c); pc=abs(a+b-2*c)
                cur[i]=(cur[i]+(a if pa<=pb and pa<=pc else b if pb<=pc else c))&255
        rows.append(cur); prev=cur
    out=[]
    for r in rows:
        if ct==6: out.append(r)
        elif ct==2:
            o=bytearray(w*4)
            o[0::4]=r[0::3]; o[1::4]=r[1::3]; o[2::4]=r[2::3]; o[3::4]=b"\xff"*w
            out.append(o)
        elif ct==3:
            o=bytearray(w*4)
            for x in range(w):
                i=r[x]; o[4*x:4*x+3]=plte[3*i:3*i+3]; o[4*x+3]=trns[i] if trns and i<len(trns) else 255
            out.append(o)
        else: raise SystemExit("colour type %d"%ct)
    return w,h,out
def save(path,w,h,rows):
    raw=b"".join(b"\x00"+bytes(r) for r in rows)
    def ck(t,b): return struct.pack(">I",len(b))+t+b+struct.pack(">I",zlib.crc32(t+b)&0xffffffff)
    open(path,"wb").write(b"\x89PNG\r\n\x1a\n"+ck(b"IHDR",struct.pack(">IIBBBBB",w,h,8,6,0,0,0))+ck(b"IDAT",zlib.compress(raw,9))+ck(b"IEND",b""))
def tile(rows,tx,ty,T=32):
    return b"".join(bytes(rows[ty*T+y][tx*T*4:(tx+1)*T*4]) for y in range(T))
def put(rows,tx,ty,data,T=32):
    for y in range(T): rows[ty*T+y][tx*T*4:(tx+1)*T*4]=data[y*T*4:(y+1)*T*4]
