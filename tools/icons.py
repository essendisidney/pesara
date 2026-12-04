"""Every Pesara icon, from the locked mark (23 Nov 2026), in a 96-unit grid:
stem rounded rect x 22..46, y 12..108 (r 12); ring centre (74,46) outer r 34, inner r 14;
ring sits behind the stem with a 4-unit gap cut around the stem.
Logo B (4 Dec 2026, Direction C): green tile, cream stem, lime ring. It was a cream tile, green stem and saffron ring."""
from PIL import Image, ImageChops, ImageDraw
import sys
CREAM=(248,245,234,255); GREEN=(12,61,56,255); YELLOW=(200,241,105,255); TILE=(12,61,56,255); CLEAR=(0,0,0,0)
BX0,BX1,BY0,BY1=22,108,12,108; CX,CY=(BX0+BX1)/2,(BY0+BY1)/2

def draw(size, frac, bg='square', stem=CREAM, ring=YELLOW):
    S=size*4; k=S*frac/(BY1-BY0)
    px=lambda x:S/2+(x-CX)*k; py=lambda y:S/2+(y-CY)*k
    base=Image.new('RGBA',(S,S),CLEAR); d=ImageDraw.Draw(base)
    if bg=='rounded': d.rounded_rectangle([0,0,S-1,S-1], radius=int(S*0.25), fill=TILE)
    elif bg=='square': d.rectangle([0,0,S,S], fill=TILE)
    # ring as a mask: outer circle minus hole minus the gap around the stem
    m=Image.new('L',(S,S),0); md=ImageDraw.Draw(m)
    md.ellipse([px(40),py(12),px(108),py(80)], fill=255)
    md.ellipse([px(60),py(32),px(88),py(60)], fill=0)
    md.rounded_rectangle([px(18),py(8),px(50),py(112)], radius=int(16*k), fill=0)
    base.paste(Image.new('RGBA',(S,S),ring),(0,0),m)
    ImageDraw.Draw(base).rounded_rectangle([px(22),py(12),px(46),py(108)], radius=int(12*k), fill=stem)
    return base.resize((size,size), Image.LANCZOS)

app=sys.argv[1]
draw(192,0.52,'rounded').save(f'{app}/public/logo192.png')
draw(192,0.52,'rounded').save(f'{app}/public/logo192-b.png')
draw(512,0.52,'rounded').save(f'{app}/public/logo512.png')
draw(512,0.52,'rounded').save(f'{app}/public/logo512-b.png')
draw(512,0.42).save(f'{app}/public/maskable512.png')
draw(512,0.42).save(f'{app}/public/maskable512-b.png')
draw(180,0.55).save(f'{app}/public/apple-touch-icon.png')
draw(180,0.55).save(f'{app}/public/apple-touch-icon-b.png')
draw(48,0.62,'rounded').save(f'{app}/public/favicon.png')
draw(48,0.62,'rounded').save(f'{app}/public/favicon.ico', sizes=[(16,16),(32,32),(48,48)])
draw(1024,0.62,'rounded').save(f'{app}/assets/images/icon.png')
draw(48,0.62,'rounded').save(f'{app}/assets/images/favicon.png')
draw(1024,0.40,'none').save(f'{app}/assets/images/android-icon-foreground.png')
draw(1024,0.40,'none',stem=(0,0,0,255),ring=(0,0,0,255)).save(f'{app}/assets/images/android-icon-monochrome.png')
draw(512,0.80,'none').save(f'{app}/assets/images/splash-icon.png')
