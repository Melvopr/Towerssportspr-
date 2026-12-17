"""Build the app's instrument bank from the GPL-2 TimGM6mb SoundFont."""
import ctypes as c
import subprocess
import sys
from pathlib import Path
import numpy as np

RATE=24000
OUT=Path(__file__).parent/'sports-instruments.mp3'
FONT=Path(sys.argv[1]) if len(sys.argv)>1 else Path('/usr/share/sounds/sf2/TimGM6mb.sf2')
lib=c.CDLL('libfluidsynth.so.3')
P,I,D,S=c.c_void_p,c.c_int,c.c_double,c.c_char_p
def func(name,restype,*arguments):
    f=getattr(lib,name)
    f.restype=restype
    f.argtypes=arguments
    return f
settings=func('new_fluid_settings',P)()
set_number=func('fluid_settings_setnum',I,P,S,D)
set_number(settings,b'synth.sample-rate',RATE)
set_number(settings,b'synth.gain',.6)
set_integer=func('fluid_settings_setint',I,P,S,I)
set_integer(settings,b'synth.reverb.active',0)
set_integer(settings,b'synth.chorus.active',0)
make_synth=func('new_fluid_synth',P,P)
sfload=func('fluid_synth_sfload',I,P,S,I)
program=func('fluid_synth_program_change',I,P,I,I)
note_on=func('fluid_synth_noteon',I,P,I,I,I)
note_off=func('fluid_synth_noteoff',I,P,I,I)
write=func('fluid_synth_write_float',I,P,I,P,I,I,P,I,I)
delete=func('delete_fluid_synth',None,P)
instruments=[
    ('trumpet',56,65),('horn',60,60),('trombone',57,53),('strings',48,60),
    ('pizzicato',45,60),('timpani',47,48),('kick',None,36),('snare',None,38),
    ('crash',None,49),('tom',None,45),('bass',38,41)
]
bank=[]
for label,patch,key in instruments:
    synth=make_synth(settings)
    if sfload(synth,str(FONT).encode(),1)<0:
        raise RuntimeError('SoundFont could not be loaded.')
    channel=9 if patch is None else 0
    if patch is not None:
        program(synth,channel,patch)
    note_on(synth,channel,key,106)
    samples=np.zeros((RATE,2),dtype=np.float32)
    sustain=round(.77*RATE)
    for start,end in [(0,sustain),(sustain,RATE)]:
        if start:
            note_off(synth,channel,key)
        addr=samples[start:].ctypes.data
        write(synth,end-start,addr,0,2,addr,1,2)
    delete(synth)
    mono=samples.mean(axis=1)
    peak=float(np.max(np.abs(mono)))
    if peak<.01:
        raise RuntimeError(f'Empty instrument: {label}')
    mono=mono/peak*.87
    mono[-2400:] *= np.linspace(1,0,2400,dtype=np.float32)
    bank.append(mono)
samples=np.concatenate(bank).astype('<f4')
subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(RATE),'-ac','1','-i','pipe:',
                '-c:a','libmp3lame','-b:a','56k',str(OUT)],input=samples.tobytes(),check=True)
