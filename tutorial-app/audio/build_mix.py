# Monta audio/mix.wav: narracao (audio/vo.mp3, ElevenLabs, voz Vitoria) cortada por frase
# e posicionada em cada passo do video + toques e um pad baixo.
import numpy as np, subprocess, wave
sr = 48000; END = 1412; N = int(sr * END / 30)
vo = np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i','audio/vo.mp3','-ac','1','-ar',str(sr),'-f','s16le','-'],capture_output=True,check=True).stdout, np.int16) / 32768
# (inicio, fim) de cada frase no arquivo da voz -> segundo do video onde começa
LINES = [(0.0,3.28,0.15),(3.44,5.2,3.7),(5.44,7.08,5.6),(7.2,11.04,9.0),(11.2,14.16,12.95),
 (14.32,16.52,16.0),(16.64,20.0,18.35),(20.16,21.96,22.0),(22.08,23.52,23.9),(23.6,26.04,27.0),
 (26.16,28.04,30.67),(28.16,29.96,34.33),(30.08,32.52,36.6),(32.64,37.04,40.4),(37.2,38.88,45.3)]
out = np.zeros(N); voice = np.zeros(N)
prev = 0
for a, b, at in LINES:
    at = max(at, prev + 0.12)
    seg = vo[max(0, int((a - .04) * sr)):int((b + .12) * sr)].copy()
    f = int(.01 * sr); seg[:f] *= np.linspace(0, 1, f); seg[-f:] *= np.linspace(1, 0, f)
    i = int(at * sr); voice[i:i + len(seg)] += seg[:N - i]; prev = at + (b - a)
    print(f'{at:6.2f}-{prev:6.2f}')
def tap(fr, g=.18, fq=1900):
    t = np.arange(int(.06 * sr)) / sr; s = np.sin(2*np.pi*fq*t)*np.exp(-t*90) + .4*np.sin(2*np.pi*fq*1.5*t)*np.exp(-t*140)
    i = int(fr / 30 * sr); out[i:i + len(s)] += g * s[:N - i]
def chime(fr, g=.10, base=660):
    t = np.arange(int(1.2 * sr)) / sr; s = sum(np.sin(2*np.pi*base*m*t)*np.exp(-t*(3+2*k)) for k, m in enumerate([1, 1.5, 2])) / 3
    i = int(fr / 30 * sr); out[i:i + len(s)] += g * s[:N - i]
for fr in [310, 422, 520, 850, 960, 1070, 1200]: tap(fr)
for fr in [540, 1090]: chime(fr)
chime(1358, .14, 523)
t = np.arange(N) / sr
out += sum(np.sin(2*np.pi*f*t) for f in [110, 164.8, 220]) * .010 * np.minimum(1, t / 2) * np.minimum(1, (N / sr - t) / 1.2)
mix = np.clip(voice / max(1e-6, np.abs(voice).max()) * .9 + out, -1, 1)
w = wave.open('audio/mix.wav', 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes((mix * 32767 * .95).astype(np.int16).tobytes()); w.close()
