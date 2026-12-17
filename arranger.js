const sampleRate=44100;
const definitions=[
  ['trumpet',65],['horn',60],['trombone',53],['strings',60],['pizzicato',60],
  ['timpani',48],['kick',36],['snare',38],['crash',49],['tom',45],['bass',41]
];
let instrumentBank;
async function getInstrumentBank() {
  if (!instrumentBank) {
    instrumentBank=(async()=>{
      const response=await fetch('./sports-instruments.b64');
      if (!response.ok) throw Error('No se pudieron cargar los instrumentos.');
      const decoder=new OfflineAudioContext(1,1,sampleRate);
      const bytes=Uint8Array.from(atob((await response.text()).trim()),character=>character.charCodeAt(0));
      const decoded=await decoder.decodeAudioData(bytes.buffer);
      const data=decoded.getChannelData(0);
      if (data.length<decoded.sampleRate*(definitions.length-.02)) throw Error('Banco incompleto.');
      return {samples:data,rate:decoded.sampleRate};
    })().catch(error=>{instrumentBank=undefined;throw error;});
  }
  return instrumentBank;
}
const presets={
  tv:{tempo:126,root:53,brass:.95,strings:.53,bass:.68,drums:.91,name:'Apertura deportiva',
    chords:[[0,0,3,7],[-4,0,4,7],[3,0,4,7],[-2,0,4,7],[0,0,3,7]]},
  epic:{tempo:111,root:50,brass:.79,strings:.89,bass:.62,drums:.80,name:'Gran final',
    chords:[[0,0,3,7],[-4,0,4,7],[-2,0,4,7],[-5,0,4,7],[0,0,3,7]]},
  arena:{tempo:144,root:55,brass:.75,strings:.37,bass:.90,drums:1.02,name:'Energía de estadio',
    chords:[[0,0,3,7],[3,0,4,7],[-2,0,4,7],[-4,0,4,7],[0,0,3,7]]}
};
function settings(prompt,style) {
  const words=prompt.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const detected=/estadio|arena|rapido|trap|perreo/.test(words)?'arena':
    /epic|orquest|cinema|final/.test(words)?'epic':'tv';
  const preset={...presets[style==='auto'?detected:style]};
  const tempo=words.match(/\b(\d{2,3})\s*bpm\b/);
  if(tempo) preset.tempo=Math.min(170,Math.max(78,Number(tempo[1])));
  if(/metal|brass|trompet/.test(words)) preset.brass+=.17;
  if(/cuerda|string|violin/.test(words)) preset.strings+=.22;
  if(/tambor|percusi|drum|redobl/.test(words)) preset.drums+=.18;
  if(/bajo|bass|grave/.test(words)) preset.bass+=.13;
  if(/sin metal|sin trompet|no brass/.test(words)) preset.brass=0;
  if(/sin tambor|sin percusi|no drums/.test(words)) preset.drums=0;
  return preset;
}

function renderTrack(seconds,preset,seed,bank) {
  const frames=seconds*sampleRate;
  const left=new Float32Array(frames);
  const right=new Float32Array(frames);
  const beat=60/preset.tempo;
  function random() {
    seed^=seed<<13; seed^=seed>>>17; seed^=seed<<5;
    return (seed>>>0)/4294967296;
  }
  const instruments=new Map(definitions.map(([name,key],index)=>[name,{index,key}]));
  const points=bank.samples;
  const sourceRate=bank.rate;
  function play(name,time,pitch,duration,volume,pan=0,sustain=false) {
    if(volume<=0||time>=seconds||duration<=0) return;
    const {index,key}=instruments.get(name);
    const rate=2**((pitch-key)/12);
    const offset=index*sourceRate;
    const start=Math.max(0,Math.round(time*sampleRate));
    const gainL=volume*Math.sqrt((1-pan)*.5);
    const gainR=volume*Math.sqrt((1+pan)*.5);
    const length=Math.min(frames-start,Math.ceil(sampleRate*Math.min(duration,sustain?duration:.98/rate)));
    const attack=name==='strings'?.036:.005;
    const release=sustain?.12:.057;
    const increment=rate*sourceRate/sampleRate;
    const loopStart=.34*sourceRate, loopEnd=.70*sourceRate, overlap=.045*sourceRate;
    let position=0;
    for(let i=0;i<length;i++,position+=increment) {
      if(sustain&&position>=loopEnd) position=loopStart+overlap+(position-loopEnd);
      const read=Math.floor(position);
      const fraction=position-read;
      let value=points[offset+read]*(1-fraction)+points[offset+read+1]*fraction;
      if(sustain&&position>loopEnd-overlap) {
        const phase=(position-loopEnd+overlap)/overlap;
        const other=loopStart+position-loopEnd+overlap;
        const otherRead=Math.floor(other);
        const second=points[offset+otherRead]*(1-(other-otherRead))+points[offset+otherRead+1]*(other-otherRead);
        value=value*(1-phase)+second*phase;
      }
      const envelope=Math.min(1,i/(attack*sampleRate),(length-i)/(release*sampleRate));
      left[start+i]+=value*envelope*gainL;
      right[start+i]+=value*envelope*gainR;
    }
  }
  function shimmer(time,duration,volume,pan,swell=false) {
    if(!volume||time<0) return;
    const start=Math.round(time*sampleRate);
    const length=Math.min(frames-start,Math.round(duration*sampleRate));
    const gainL=volume*Math.sqrt((1-pan)*.5);
    const gainR=volume*Math.sqrt((1+pan)*.5);
    let previous=0, filtered=0;
    for(let i=0;i<length;i++) {
      const progress=i/length;
      const noise=random()*2-1;
      const high=noise-previous;
      previous=noise;
      filtered+=.24*(high-filtered);
      const envelope=swell?progress**2*Math.min(1,(1-progress)*22)
        :Math.min(1,progress*30)*((1-progress)**3);
      left[start+i]+=filtered*envelope*gainL;
      right[start+i]+=filtered*envelope*gainR;
    }
  }
  function sub(time,volume,pitch) {
    if(!volume) return;
    const start=Math.round(time*sampleRate);
    const length=Math.min(frames-start,Math.round(.42*sampleRate));
    const frequency=440*2**((pitch-69)/12);
    const omega=frequency*Math.PI*2;
    for(let i=0;i<length;i++) {
      const t=i/sampleRate;
      const value=Math.sin(omega*t)*Math.min(1,t*175)*Math.exp(-8*t)*volume;
      left[start+i]+=value; right[start+i]+=value;
    }
  }
  const patterns=[
    [[0,0,1],[1.25,1,.46],[2,2,.63],[3,3,.79]],
    [[0,2,.84],[1.5,1,.42],[2.5,0,.54],[3.25,2,.53]],
    [[0,0,.47],[.75,2,.49],[1.5,3,.57],[2.5,2,1.03]],
    [[0,3,1.10],[1.5,2,.45],[2.25,1,.45],[3,2,.75]]
  ];
  const motif=Math.floor(random()*patterns.length);
  const responses=[
    [[.5,1,.37],[1.5,2,.50],[2.25,1,.45],[3,0,.85]],
    [[0,2,.60],[1.25,0,.38],[2,1,.46],[3.25,3,.52]]
  ];
  const fillAfter=seconds>=15 ? .43*seconds : Infinity;
  const end=Math.max(1.25,Math.floor((seconds-1.04)/beat)*beat);
  const lastSwell=Math.max(0,end-4*beat);
  const riser=Math.min(end,.96);
  shimmer(end-riser,riser,.24*preset.drums,.1,true);
  const drum=(name,at,amount,pan=0)=>{
    const instrument=instruments.get(name);
    play(name,at,instrument.key,.95,amount*preset.drums,pan);
  };
  for(let bar=0;bar*4*beat<end;bar++) {
    const start=bar*4*beat;
    const tone=preset.chords[bar%4];
    const root=preset.root+tone[0];
    const lift=start>=lastSwell;
    const low=start>=fillAfter&&start<fillAfter+3*beat&&!lift;
    const theme=low ? responses[bar%responses.length]
      : patterns[lift?(motif+3)%patterns.length:(motif+bar%2)%patterns.length];
    const strength=low?.39:lift?1.13:.86;
    if(bar>0&&bar%2===0&&!low) shimmer(start-.38,.38,.17*preset.drums,-.2,true);
    for(const [step,note,length] of theme) {
      const at=start+step*beat;
      if(at>=end-.03) continue;
      const pitch=root+tone[1+(note%3)]+(note>=2?12:0);
      const hold=Math.min(beat*length,end-at-.018);
      const accent=step===0?1.08:.92;
      const individual=.94+random()*.12;
      const harmony=note===3?root+tone[2]+12:root+tone[3];
      const doubled=lift||note===3;
      const hit=preset.brass*strength*accent*individual;
      play('trumpet',at,pitch,hold,.34*hit,-.24,hold>.62);
      play('horn',at+.012,pitch-12,hold*.96,.34*hit,.31,hold>.62);
      if(doubled) play('horn',at+.023,harmony,hold*.88,.20*hit,-.46,true);
      if (step===0||note===3) {
        play('horn',at+.013,root+tone[2],hold,.23*hit,.42,true);
        play('trombone',at+.012,root-12,hold,.34*hit,-.12,true);
      }
    }
    for(let quarter=0;quarter<4;quarter++) {
      const t=start+quarter*beat;
      if(t>=end-.02) break;
      const accent=quarter%2===0;
      const bassPitch=root-12+(quarter===3?7:0);
      play('bass',t,bassPitch,Math.min(beat*.69,end-t),(.22+(.1*accent))*preset.bass);
      if(accent) {
        drum('kick',t,low?.25:.52);
        sub(t,.13*preset.drums,root-24);
      } else drum('snare',t,low?.22:.38,-.08);
      for(let half=0;half<2;half++) {
        const time=t+half*beat/2+(half?.009*random():0);
        if(time>=end-.02) break;
        const pitch=root+tone[1+(quarter+half)%3]+12;
        play('pizzicato',time,pitch,beat*.38,(accent?.16:.11)*preset.strings,-.51);
        if(!low) shimmer(time,.071,(half?.084:.055)*preset.drums,half?.47:-.37);
      }
      if(quarter===0) {
        if(!low) drum('crash',t,bar%2===0?.29:.14,.33);
        play('timpani',t,root-12,.75,.33*preset.drums,-.18);
        for(let i=1;i<=3;i++) {
          const sustainedPitch=root+tone[i]+(i===3?12:0);
          play('strings',t+i*.016,sustainedPitch,Math.min(end-t,beat*3.5),.14*preset.strings,(i-2)*.58,true);
        }
      }
      if(quarter===3||lift&&quarter===2) {
        for(let roll=1;roll<=3;roll++) {
          const time=t+roll*beat/4;
          if(time<end-.03) drum(roll%2?'tom':'snare',time,(.11+roll*.075)*strength,roll%2?.21:-.21);
        }
      }
    }
  }
  const final=preset.root;
  const hold=seconds-end;
  const chord=preset.chords[4];
  play('timpani',end,final-12,.8,.60*preset.drums,-.15);
  drum('kick',end,.64);
  drum('crash',end,.48,.41);
  shimmer(end,Math.min(.75,hold),.21*preset.drums,-.4);
  sub(end,.28*preset.drums,final-24);
  play('bass',end,final-12,hold*.86,.44*preset.bass);
  for(let voice=1;voice<=3;voice++) {
    const pitch=final+chord[voice];
    play('horn',end+voice*.007,pitch,hold*.89,.32*preset.brass,(voice-2)*.5,true);
    play('strings',end,pitch,hold*.90,.22*preset.strings,(2-voice)*.55,true);
  }
  play('trombone',end+.013,final-12,hold*.9,.49*preset.brass,-.16,true);
  play('trumpet',end+.019,final+12,hold*.88,.48*preset.brass,.07,true);

  // Early reflections, linked stereo compression and peak headroom.
  const reflections=[
    [Math.round(.021*sampleRate),.11],
    [Math.round(.037*sampleRate),.09],
    [Math.round(.066*sampleRate),.065],
    [Math.round(.105*sampleRate),.048],
    [Math.round(.153*sampleRate),.027]
  ];
  for(let i=frames-1;i>=0;i--) {
    for(let n=0;n<reflections.length;n++) {
      const [offset,amount]=reflections[n];
      if(i<offset) continue;
      left[i]+=amount*(n%2===0?right:left)[i-offset];
      right[i]+=amount*(n%2===0?left:right)[i-offset];
    }
  }
  const attack=1-Math.exp(-1/(sampleRate*.008));
  const release=1-Math.exp(-1/(sampleRate*.115));
  let detector=0,peak=0;
  let dcL=0,dcR=0;
  const dcRate=1-Math.exp(-2*Math.PI*26/sampleRate);
  for(let i=0;i<frames;i++) {
    dcL+=(left[i]-dcL)*dcRate;
    dcR+=(right[i]-dcR)*dcRate;
    left[i]-=dcL; right[i]-=dcR;
    const level=Math.max(Math.abs(left[i]),Math.abs(right[i]));
    detector+=(level-detector)*(level>detector?attack:release);
    const reduction=detector>.31?(.31/detector)**.30:1;
    left[i]*=reduction; right[i]*=reduction;
    peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));
  }
  const gain=Math.min(3.2,1.47/Math.max(.001,peak));
  const pcm=new ArrayBuffer(44+frames*4);
  const wav=new DataView(pcm);
  const marker=(offset,text)=>{for(let i=0;i<text.length;i++) wav.setUint8(offset+i,text.charCodeAt(i));};
  marker(0,'RIFF'); wav.setUint32(4,pcm.byteLength-8,true); marker(8,'WAVE');
  marker(12,'fmt '); wav.setUint32(16,16,true); wav.setUint16(20,1,true);
  wav.setUint16(22,2,true); wav.setUint32(24,sampleRate,true);
  wav.setUint32(28,sampleRate*4,true); wav.setUint16(32,4,true); wav.setUint16(34,16,true);
  marker(36,'data'); wav.setUint32(40,frames*4,true);
  for(let i=0;i<frames;i++) {
    const envelope=Math.min(1,i/(sampleRate*.007),(frames-i)/(sampleRate*.21));
    wav.setInt16(44+i*4,Math.tanh(left[i]*gain)*envelope*32600,true);
    wav.setInt16(46+i*4,Math.tanh(right[i]*gain)*envelope*32600,true);
  }
  return pcm;
}
