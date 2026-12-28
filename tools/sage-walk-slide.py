import json,sys,math
d=json.load(open(sys.argv[1])); S=d['states']
def sw(side,ph):
    a=0 if side=='L' else 0.5; u=ph-a; return 0<=u<0.4
res={}
for side,f,t in (('L','lf','lt'),('R','rf','rt')):
    slides=[];tslides=[];minToe=9;minAnk=9
    for i in range(1,len(S)):
        a,b=S[i-1],S[i]
        if not a.get(f) or not b.get(f): continue
        if a['mode'] not in('standing','shelve','writing','sit_turn'): continue
        minToe=min(minToe,b[t][1]); minAnk=min(minAnk,b[f][1])
        if sw(side,a['gph']) or sw(side,b['gph']): continue
        dd=math.hypot(b[f][0]-a[f][0],b[f][2]-a[f][2]); tt=math.hypot(b[t][0]-a[t][0],b[t][2]-a[t][2])
        slides.append(dd); tslides.append(tt)
    slides.sort(); tslides.sort()
    res[side]=dict(n=len(slides),ankle_p95_mm=round(1000*slides[int(.95*len(slides))-1],1) if slides else None,ankle_max_mm=round(1000*max(slides),1) if slides else None,toe_min_slide_mm=round(1000*min(max(x,y) for x,y in zip(slides,tslides)),1) if slides else None,toe_p95_mm=round(1000*tslides[int(.95*len(tslides))-1],1) if tslides else None,minToeY=round(minToe,3),minAnkleY=round(minAnk,3))
# knee pops: frame-to-frame knee position jump
kp=[]
for i in range(1,len(S)):
    for k in('lk','rk'):
        if S[i].get(k) and S[i-1].get(k): kp.append(math.dist(S[i][k],S[i-1][k]))
print(json.dumps(res), 'knee max jump mm', round(1000*max(kp),1) if kp else None, 'steps', S[-1]['steps'], 'frames', len(S))
