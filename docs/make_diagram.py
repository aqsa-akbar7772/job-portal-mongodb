# Generates docs/database_design.drawio (editable in Draw.io) and docs/database_design.svg/.png from one layout spec
import html, sys, os
out = sys.argv[1]
W, ROW, HEAD = 380, 19, 30
C = {  # name: (x, y, header colour, rows)   row = (field, type, tag)  tag: PK FK UQ E(embedded) ''
 "companies": (40, 40, "#dae8fc", [
   ("_id", "ObjectId", "PK"), ("name", "string", ""), ("registrationNo", "string  SECP-######", "UQ"),
   ("industry", "string", ""), ("size", "enum", ""), ("website", "string", ""),
   ("headquarters", "{ city, country }", "E"), ("verified", "bool", ""), ("rating", "double 0–5", ""),
   ("recruiters[ ]", "{ recruiterId, name, email, designation }  ≤25", "E"), ("createdAt", "date", "")]),
 "jobs": (680, 40, "#d5e8d4", [
   ("_id", "ObjectId", "PK"), ("companyId", "ObjectId → companies", "FK"), ("company", "{ name, industry }  snapshot", "E"),
   ("postedBy", "ObjectId → companies.recruiters", "FK"), ("title", "string", ""), ("description", "string", ""),
   ("category", "enum (10)", ""), ("skillsRequired[ ]", "string, unique items", "E"), ("employmentType", "enum", ""),
   ("workMode", "enum Onsite/Remote/Hybrid", ""), ("location", "{ city, country }", "E"),
   ("salary", "{ min ≤ max, currency }", "E"), ("experienceRequired", "{ min ≤ max }", "E"), ("openings", "int 1–500", ""),
   ("status", "enum Draft/Open/Closed", ""), ("postedAt", "date", ""), ("deadline", "date > postedAt", ""),
   ("stats", "{ applications, views }  counters", "E")]),
 "candidates": (40, 470, "#ffe6cc", [
   ("_id", "ObjectId", "PK"), ("fullName", "string", ""), ("email", "string lower-case", "UQ"),
   ("phone", "string +92-3XX-XXXXXXX", ""), ("location", "{ city, country }", "E"), ("headline", "string", ""),
   ("skills[ ]", "string, 1–30, unique items", "E"), ("experienceYears", "number 0–50", ""),
   ("education[ ]", "{ degree, field, institute, year, cgpa 0–4 }", "E"),
   ("workHistory[ ]", "{ company, title, from, to }", "E"), ("expectedSalary", "number", ""),
   ("preferredWorkMode", "enum", ""), ("resumeUrl", "string (optional)", ""), ("isActive", "bool", ""), ("createdAt", "date", "")]),
 "applications": (680, 530, "#f8cecc", [
   ("_id", "ObjectId", "PK"), ("jobId", "ObjectId → jobs", "FK"), ("candidateId", "ObjectId → candidates", "FK"),
   ("companyId", "ObjectId → companies (for reports)", "FK"), ("(jobId, candidateId)", "one application per job", "UQ"),
   ("status", "enum (7 stages)", ""), ("appliedAt", "date", ""), ("coverLetter", "string (optional)", ""),
   ("expectedSalary", "number", ""), ("statusHistory[ ]", "{ status, at, note }  audit trail", "E"), ("updatedAt", "date", "")]),
 "interviews": (1320, 530, "#e1d5e7", [
   ("_id", "ObjectId", "PK"), ("applicationId", "ObjectId → applications", "FK"), ("jobId", "ObjectId → jobs", "FK"),
   ("candidateId", "ObjectId → candidates", "FK"), ("(applicationId, round)", "one row per round", "UQ"),
   ("round", "int 1–5", ""), ("scheduledAt", "date", ""), ("mode", "enum Onsite/Video/Phone", ""),
   ("interviewers[ ]", "string", "E"), ("durationMins", "int", ""), ("result", "enum (5)", ""),
   ("feedback", "{ rating 1–5, comments }", "E")]),
}
TAGCOL = {"PK": "#b85450", "FK": "#6c8ebf", "UQ": "#9673a6", "E": "#82b366", "": "#666666"}
def h(name): return HEAD + len(C[name][3]) * ROW + 8
def box(name): x, y, _, _ = C[name]; return x, y, W, h(name)
# edges: (from, to, label, points[(x,y)...] including endpoints, dashed)
cx, cy, cw, ch = box("companies"); jx, jy, jw, jh = box("jobs"); ax, ay, aw, ah = box("applications")
kx, ky, kw, kh = box("candidates"); ix, iy, iw, ih = box("interviews")
E = [
 ("companies", "jobs", "1 : N  posts|jobs.companyId", [(cx+cw, cy+60), (jx, cy+60)], False),
 ("jobs", "applications", "1 : N  receives|applications.jobId", [(jx+jw/2, jy+jh), (ax+aw/2, ay)], False),
 ("candidates", "applications", "1 : N  submits|applications.candidateId", [(kx+kw, ay+150), (ax, ay+150)], False),
 ("applications", "interviews", "1 : N  rounds|interviews.applicationId", [(ax+aw, ay+60), (ix, ay+60)], False),
 ("companies", "applications", "1 : N|applications.companyId|copied for reports",
    [(cx+cw, cy+ch-40), (550, cy+ch-40), (550, ay+40), (ax, ay+40)], True),
]
TOTAL_W, TOTAL_H = 1740, max(ay+ah, ky+kh, iy+ih) + 40
LEG = (1320, 40)
LEGEND = [("PK", "primary key (_id)"), ("FK", "reference to another collection"), ("UQ", "unique index (no duplicates)"),
          ("E", "embedded document / array"), ("", "$jsonSchema validator + $expr rules on every collection")]

# ---------------- draw.io XML ----------------
cells = ['<mxCell id="0"/>', '<mxCell id="1" parent="0"/>']
nid = [2]
def new_id(): nid[0] += 1; return f"c{nid[0]}"
ids = {}
for name, (x, y, col, rows) in C.items():
    bid = new_id(); ids[name] = bid
    cells.append(f'<mxCell id="{bid}" value="{name}" style="swimlane;fontStyle=1;fontSize=14;childLayout=stackLayout;horizontal=1;startSize={HEAD};horizontalStack=0;resizeParent=1;collapsible=1;marginBottom=0;fillColor={col};strokeColor=#555555;rounded=1;arcSize=4;" vertex="1" parent="1"><mxGeometry x="{x}" y="{y}" width="{W}" height="{h(name)}" as="geometry"/></mxCell>')
    for i, (f, t, tag) in enumerate(rows):
        label = f"<b>{html.escape(f)}</b> : {html.escape(t)}" + (f' <font color="{TAGCOL[tag]}"><b>[{tag}]</b></font>' if tag else "")
        style = "text;html=1;align=left;verticalAlign=middle;spacingLeft=8;overflow=hidden;rotatable=0;fontSize=11;" + ("fontStyle=2;" if tag == "E" else "")
        cells.append(f'<mxCell id="{new_id()}" value="{html.escape(label)}" style="{style}" vertex="1" parent="{bid}"><mxGeometry y="{HEAD + i*ROW}" width="{W}" height="{ROW}" as="geometry"/></mxCell>')
for (a, b, label, pts, dashed) in E:
    (x0, y0), (x1, y1) = pts[0], pts[-1]
    ax0, ay0, aw0, ah0 = box(a); bx0, by0, bw0, bh0 = box(b)
    ex, ey = (x0-ax0)/aw0, (y0-ay0)/ah0; nx, ny = (x1-bx0)/bw0, (y1-by0)/bh0
    style = f"edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;endArrow=ERmany;startArrow=ERmandOne;endFill=0;startFill=0;strokeWidth=1.5;fontSize=11;labelBackgroundColor=#ffffff;exitX={ex:.3f};exitY={ey:.3f};exitDx=0;exitDy=0;entryX={nx:.3f};entryY={ny:.3f};entryDx=0;entryDy=0;" + ("dashed=1;" if dashed else "")
    mids = "".join(f'<mxPoint x="{px}" y="{py}"/>' for px, py in pts[1:-1])
    cells.append(f'<mxCell id="{new_id()}" value="{html.escape(label.replace('|', '<br>'))}" style="{style}" edge="1" parent="1" source="{ids[a]}" target="{ids[b]}"><mxGeometry relative="1" as="geometry">{"<Array as=\"points\">"+mids+"</Array>" if mids else ""}</mxGeometry></mxCell>')
lx, ly = LEG
leg_html = "<b>Legend</b><br>" + "<br>".join((f'<font color="{TAGCOL[t]}"><b>[{t}]</b></font> ' if t else "• ") + html.escape(d) for t, d in LEGEND)
cells.append(f'<mxCell id="{new_id()}" value="{html.escape(leg_html)}" style="rounded=1;whiteSpace=wrap;html=1;align=left;verticalAlign=top;spacing=10;fillColor=#f5f5f5;strokeColor=#999999;fontSize=11;arcSize=6;" vertex="1" parent="1"><mxGeometry x="{lx}" y="{ly}" width="{W}" height="140" as="geometry"/></mxCell>')
title = "<b style='font-size:18px'>Job Portal &amp; Recruitment System — MongoDB Database Design</b><br>Database: jobPortalDB · 5 collections · references for unbounded / independent data, embedding for bounded owned data"
cells.append(f'<mxCell id="{new_id()}" value="{html.escape(title)}" style="text;html=1;whiteSpace=wrap;align=left;verticalAlign=top;fontSize=12;" vertex="1" parent="1"><mxGeometry x="{lx}" y="210" width="{W}" height="90" as="geometry"/></mxCell>')
xml = f'<mxfile host="app.diagrams.net"><diagram id="jobportal" name="Database Design"><mxGraphModel dx="1600" dy="1000" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="{TOTAL_W}" pageHeight="{TOTAL_H}" math="0" shadow="0"><root>{"".join(cells)}</root></mxGraphModel></diagram></mxfile>'
open(os.path.join(out, "database_design.drawio"), "w").write(xml)

# ---------------- SVG (same layout) ----------------
e = html.escape
s = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{TOTAL_W}" height="{TOTAL_H}" viewBox="0 0 {TOTAL_W} {TOTAL_H}" font-family="Inter, DejaVu Sans, sans-serif">',
     f'<rect width="100%" height="100%" fill="#ffffff"/>',
     '<defs><marker id="many" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="12" markerHeight="12" orient="auto"><path d="M11,6 L1,1 M11,6 L1,11 M11,6 L1,6" stroke="#333" stroke-width="1.3" fill="none"/></marker>'
     '<marker id="one" viewBox="0 0 12 12" refX="1" refY="6" markerWidth="12" markerHeight="12" orient="auto"><path d="M4,1 L4,11 M7,1 L7,11" stroke="#333" stroke-width="1.3"/></marker></defs>']
for (a, b, label, pts, dashed) in E:
    d = "M" + " L".join(f"{px},{py}" for px, py in pts)
    s.append(f'<path d="{d}" fill="none" stroke="#333" stroke-width="1.5" {"stroke-dasharray=\"6 4\"" if dashed else ""} marker-start="url(#one)" marker-end="url(#many)"/>')
for name, (x, y, col, rows) in C.items():
    H = h(name)
    s.append(f'<rect x="{x}" y="{y}" width="{W}" height="{H}" rx="6" fill="#ffffff" stroke="#555" stroke-width="1.2"/>')
    s.append(f'<path d="M{x},{y+HEAD} V{y+6} Q{x},{y} {x+6},{y} H{x+W-6} Q{x+W},{y} {x+W},{y+6} V{y+HEAD} Z" fill="{col}" stroke="#555" stroke-width="1.2"/>')
    s.append(f'<text x="{x+W/2}" y="{y+20}" text-anchor="middle" font-size="15" font-weight="700" fill="#222">{name}</text>')
    for i, (f, t, tag) in enumerate(rows):
        ty = y + HEAD + i*ROW + 14
        if i % 2: s.append(f'<rect x="{x+1}" y="{y+HEAD+i*ROW}" width="{W-2}" height="{ROW}" fill="#fafafa"/>')
        style = ' font-style="italic"' if tag == "E" else ""
        s.append(f'<text x="{x+8}" y="{ty}" font-size="11.5" fill="#222"{style}><tspan font-weight="700">{e(f)}</tspan><tspan fill="#555"> : {e(t)}</tspan></text>')
        if tag: s.append(f'<text x="{x+W-8}" y="{ty}" text-anchor="end" font-size="11" font-weight="700" fill="{TAGCOL[tag]}">[{tag}]</text>')
for (a, b, label, pts, dashed) in E:
    # place label at the middle of the longest segment
    segs = list(zip(pts, pts[1:])); (p, q) = max(segs, key=lambda sg: abs(sg[0][0]-sg[1][0]) + abs(sg[0][1]-sg[1][1]))
    mx, my = (p[0]+q[0])/2, (p[1]+q[1])/2
    lines = label.split("|")
    wbox = max(len(l) for l in lines) * 6.4 + 14; hbox = 16 * len(lines) + 4
    if p[0] == q[0] and dashed: mx -= 0
    s.append(f'<rect x="{mx-wbox/2}" y="{my-hbox/2}" width="{wbox}" height="{hbox}" rx="3" fill="#ffffff" stroke="#bbb" stroke-width="0.6"/>')
    for k, l in enumerate(lines):
        s.append(f'<text x="{mx}" y="{my-hbox/2+14+k*16}" text-anchor="middle" font-size="11" fill="#333">{e(l.strip())}</text>')
s.append(f'<rect x="{lx}" y="{ly}" width="{W}" height="140" rx="6" fill="#f5f5f5" stroke="#999"/>')
s.append(f'<text x="{lx+12}" y="{ly+22}" font-size="13" font-weight="700">Legend</text>')
for k, (t, d) in enumerate(LEGEND):
    yy = ly + 44 + k*19
    s.append(f'<text x="{lx+12}" y="{yy}" font-size="11.5" font-weight="700" fill="{TAGCOL[t]}">{"["+t+"]" if t else "•"}</text><text x="{lx+48}" y="{yy}" font-size="11.5" fill="#333">{e(d)}</text>')
s.append(f'<text x="{lx}" y="{230}" font-size="17" font-weight="700" fill="#222">Job Portal &amp; Recruitment System</text>')
s.append(f'<text x="{lx}" y="{252}" font-size="13" fill="#444">MongoDB database design — jobPortalDB</text>')
for k, l in enumerate(["5 collections · 2 hard rules for choosing:", "• REFERENCE data that is unbounded or queried", "   on its own (applications, interviews, jobs)",
                       "• EMBED small, bounded data that is owned and", "   read together (education, recruiters, history)"]):
    s.append(f'<text x="{lx}" y="{280+k*18}" font-size="12" fill="#444">{e(l)}</text>')
s.append("</svg>")
open(os.path.join(out, "database_design.svg"), "w").write("\n".join(s))
print("ok", TOTAL_W, TOTAL_H)
