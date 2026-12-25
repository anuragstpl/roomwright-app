# Roomwright's icon: a white floor plan (outer walls, one inner wall, a door swing) on blue.
import cairosvg

BG = "#2f5bea"

def plan(scale=1.0, mono=False):
    s = scale
    X = lambda v: 512 + (v - 512) * s
    W = lambda v: v * s
    c = "#ffffff"
    sw = W(64)
    p = []
    # the same mark as the app's header: a room with an inner wall that makes a corner room
    p.append(f'<rect x="{X(262)}" y="{X(262)}" width="{W(500)}" height="{W(500)}" rx="{W(36)}" fill="none" stroke="{c}" stroke-width="{sw}" stroke-linejoin="round"/>')
    p.append(f'<path d="M{X(512)} {X(262)} V{X(512)} H{X(762)}" fill="none" stroke="{c}" stroke-width="{sw}" stroke-linejoin="round"/>')
    # a door swing in the big room's corner
    p.append(f'<path d="M{X(262)} {X(600)} A{W(162)} {W(162)} 0 0 1 {X(424)} {X(762)}" fill="none" stroke="{c}" stroke-width="{W(26)}" stroke-linecap="round" opacity="{1 if mono else 0.7}"/>')
    return "".join(p)

def svg(body, bg=None):
    b = f'<rect width="1024" height="1024" fill="{bg}"/>' if bg else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">{b}{body}</svg>'

files = {
    "icon.svg": svg(plan(1.0), BG),
    "icon-fg.svg": svg(plan(0.86)),
    "icon-bg.svg": svg("", BG),
    "icon-mono.svg": svg(plan(0.86, mono=True)),
}
for name, content in files.items():
    open(name, "w").write(content)
    cairosvg.svg2png(bytestring=content.encode(), write_to=name.replace(".svg", ".png"), output_width=1024, output_height=1024)
cairosvg.svg2png(bytestring=files["icon.svg"].encode(), write_to="play-icon-512.png", output_width=512, output_height=512)
print("ok")
