from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, KeepTogether
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfbase import pdfmetrics
from reportlab.lib.colors import HexColor
from xml.sax.saxutils import escape

OUT='output/pdf/EGX_Version_Tracker_Endpoints.pdf'
NAVY=HexColor('#173B70'); DEEP=HexColor('#102C50'); GOLD=HexColor('#C6A052'); PALE=HexColor('#F0F4F7'); INK=HexColor('#243B58'); MUTED=HexColor('#68798D'); LINE=HexColor('#D5DEE7'); CYAN=HexColor('#55B8D5')

styles=getSampleStyleSheet()
styles.add(ParagraphStyle(name='TitleCustom',parent=styles['Title'],fontName='Helvetica-Bold',fontSize=24,leading=29,textColor=DEEP,spaceAfter=5))
styles.add(ParagraphStyle(name='SubCustom',parent=styles['Normal'],fontName='Helvetica',fontSize=9.5,leading=14,textColor=MUTED,spaceAfter=10))
styles.add(ParagraphStyle(name='SectionCustom',parent=styles['Heading2'],fontName='Helvetica-Bold',fontSize=13,leading=16,textColor=NAVY,spaceBefore=7,spaceAfter=6,keepWithNext=True))
styles.add(ParagraphStyle(name='BodyCustom',parent=styles['BodyText'],fontName='Helvetica',fontSize=8.6,leading=12,textColor=INK,spaceAfter=5))
styles.add(ParagraphStyle(name='SmallCustom',parent=styles['BodyText'],fontName='Helvetica',fontSize=7.6,leading=10,textColor=MUTED))
styles.add(ParagraphStyle(name='Cell',parent=styles['BodyText'],fontName='Helvetica',fontSize=7.7,leading=10,textColor=INK))
styles.add(ParagraphStyle(name='CellHead',parent=styles['BodyText'],fontName='Helvetica-Bold',fontSize=7.2,leading=9,textColor=colors.white))
styles.add(ParagraphStyle(name='CodeBox',parent=styles['Code'],fontName='Courier',fontSize=7.2,leading=9.3,textColor=DEEP,backColor=PALE,borderColor=LINE,borderWidth=.4,borderPadding=7,spaceBefore=3,spaceAfter=7))
styles.add(ParagraphStyle(name='Url',parent=styles['BodyText'],fontName='Courier-Bold',fontSize=9,leading=13,textColor=DEEP))

P=lambda text, style='BodyCustom': Paragraph(text, styles[style])
def cell(text, head=False): return Paragraph(text, styles['CellHead' if head else 'Cell'])
def table(rows, widths, header=True):
    data=[]
    for ri,row in enumerate(rows): data.append([cell(str(x),header and ri==0) for x in row])
    t=Table(data,colWidths=widths,repeatRows=1 if header else 0,hAlign='LEFT')
    cmds=[('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),6),('RIGHTPADDING',(0,0),(-1,-1),6),('TOPPADDING',(0,0),(-1,-1),5),('BOTTOMPADDING',(0,0),(-1,-1),5),('LINEBELOW',(0,0),(-1,-1),.35,LINE)]
    if header: cmds += [('BACKGROUND',(0,0),(-1,0),NAVY),('LINEBELOW',(0,0),(-1,0),1,GOLD)]
    for i in range(1 if header else 0,len(rows)):
        if i%2==0: cmds.append(('BACKGROUND',(0,i),(-1,i),HexColor('#F8FAFB')))
    t.setStyle(TableStyle(cmds)); return t

def endpoint(method,path,access,notes): return [method,path,access,notes]

def page(canvas,doc):
    canvas.saveState(); w,h=A4
    canvas.setFillColor(NAVY); canvas.rect(0,h-8*mm,w,8*mm,stroke=0,fill=1)
    canvas.setFillColor(GOLD); canvas.rect(0,h-8*mm,27*mm,1.2*mm,stroke=0,fill=1)
    canvas.setFont('Helvetica-Bold',8); canvas.setFillColor(NAVY); canvas.drawString(18*mm,10*mm,'EGX / OPERATIONS VERSION TRACKER')
    canvas.setFont('Courier',7.5); canvas.setFillColor(MUTED); canvas.drawRightString(w-18*mm,10*mm,f'ENDPOINT REFERENCE  /  {doc.page:02d}')
    canvas.setStrokeColor(LINE); canvas.line(18*mm,14*mm,w-18*mm,14*mm)
    canvas.restoreState()

doc=SimpleDocTemplate(OUT,pagesize=A4,rightMargin=18*mm,leftMargin=18*mm,topMargin=17*mm,bottomMargin=20*mm,title='EGX Version Tracker - URLs and API Endpoints',author='EGX Operations Version Tracker')
story=[]
story += [Spacer(1,5*mm),P('API & URL REFERENCE','SmallCustom'),P('EGX Version Tracker','TitleCustom'),P('Browser address, authentication, endpoint list, and request examples for Phase One.','SubCustom')]
story += [P('Application URLs','SectionCustom')]
story += [table([
 ['Purpose','URL'],
 ['Browser UI','http://localhost:3000/'],
 ['API base','http://localhost:3000/api'],
 ['Login endpoint','POST http://localhost:3000/api/auth/login'],
 ['Health check','Not implemented in this Phase One API'],
],[43*mm,130*mm])]
story += [Spacer(1,3*mm),P('<b>Local access:</b> keep <font name="Courier">npm run start:dev</font> running. If <font name="Courier">PORT</font> is changed in <font name="Courier">.env</font>, replace <font name="Courier">3000</font> in each URL. These localhost URLs work on the same computer only.','BodyCustom')]
story += [P('Authentication and roles','SectionCustom')]
story += [P('Sign in to receive a JWT. Send it on every other endpoint as <font name="Courier">Authorization: Bearer &lt;accessToken&gt;</font>. Tokens expire after 8 hours.','BodyCustom')]
story += [table([
 ['Role','Read data','Manage environments / rules','Test connection','Refresh collection'],
 ['ADMIN','Yes','Yes','Yes','Yes'],
 ['VIEWER','Yes','No','No','Yes'],
],[25*mm,31*mm,51*mm,34*mm,32*mm])]
story += [P('Endpoint index','SectionCustom')]
rows=[['Method','Path','Access','Purpose'],
 ['POST','/auth/login','Public','Create access token'],
 ['GET','/environments','Signed in','List environments, rules, latest run'],
 ['POST','/environments','Admin','Create environment'],
 ['PATCH','/environments/:id','Admin','Update environment'],
 ['DELETE','/environments/:id','Admin','Delete environment'],
 ['POST','/environments/:id/test-connection','Admin','Check SSH and kubectl access'],
 ['GET','/environments/namespaces','Signed in','All namespaces across all environments'],
 ['POST','/environments/refresh-all','Signed in','Collect all environments sequentially'],
 ['GET','/environments/:id/namespace-rules','Signed in','List wildcard rules'],
 ['POST','/environments/:id/namespace-rules','Admin','Add namespace rule'],
 ['DELETE','/environments/:id/namespace-rules/:ruleId','Admin','Delete namespace rule'],
 ['GET','/environments/:environmentId/components','Signed in','Search/filter current components'],
 ['POST','/environments/:environmentId/refresh','Signed in','Collect versions now'],
 ['GET','/environments/:environmentId/export.xlsx','Signed in','Download filtered Excel file']]
story += [table(rows,[15*mm,69*mm,23*mm,66*mm])]

story += [PageBreak(),Spacer(1,3*mm),P('01 / AUTHENTICATION','SmallCustom'),P('Login and environment setup','TitleCustom'),P('Use JSON request bodies. Admin-only routes return a forbidden response for Viewer accounts.','SubCustom')]
story += [P('Sign in','SectionCustom'),P('<b>POST</b> <font name="Courier">/api/auth/login</font>','BodyCustom'),P('{<br/>&nbsp; "email": "admin@example.com",<br/>&nbsp; "password": "your-admin-password"<br/>}','CodeBox'),P('Response includes <font name="Courier">accessToken</font> and a user object with <font name="Courier">id</font>, <font name="Courier">name</font>, <font name="Courier">email</font>, and <font name="Courier">role</font>.','SmallCustom')]
story += [P('Create an environment','SectionCustom'),P('<b>POST</b> <font name="Courier">/api/environments</font> · Admin only','BodyCustom')]
story += [P('{<br/>&nbsp; "name": "Test",<br/>&nbsp; "type": "TEST",<br/>&nbsp; "host": "10.0.0.12",<br/>&nbsp; "port": 22,<br/>&nbsp; "username": "ops-reader",<br/>&nbsp; "password": "ssh-account-password",<br/>&nbsp; "hostKeyFingerprint": "SHA256:...",<br/>&nbsp; "kubeconfigPath": "/home/ops/.kube/config"<br/>}','CodeBox')]
story += [P('<b>Local mode:</b> choose <font name="Courier">LOCAL_KUBECONFIG</font>, use <font name="Courier">~/.kube/config</font>, and set <font name="Courier">kubeContext</font> to a value from <font name="Courier">kubectl config get-contexts</font> (for example <font name="Courier">kind-k8s-lab</font>). No SSH credentials are needed.','BodyCustom')]
story += [P('<b>Remote SSH mode:</b> requires name, type (<font name="Courier">DEV</font>, <font name="Courier">TEST</font>, or <font name="Courier">PROD</font>), host, username, password, SHA256 host fingerprint, and kubeconfigPath. Port defaults to 22. Passwords are encrypted before storage and omitted from responses. Verify the fingerprint with your infrastructure administrator.','BodyCustom')]
story += [P('Update, delete, and test','SectionCustom')]
story += [table([
 ['Request','Details'],
 ['PATCH /api/environments/:id','Send only fields to update. Omit password to keep the existing encrypted password.'],
 ['DELETE /api/environments/:id','Deletes the environment and its related rules, runs, and components.'],
 ['POST /api/environments/:id/test-connection','Returns success/message and kubectl version when the fixed read-only SSH check passes.'],
],[58*mm,115*mm])]
story += [Spacer(1,3*mm),P('Environment fields available in GET /environments','SectionCustom')]
story += [P('Each record includes id, name, type, host, port, username, hostKeyFingerprint, kubeconfigPath, namespaceRules, and the latest run summary. Credential material is never returned. Use Settings in the browser UI to manage environments.','BodyCustom')]

story += [PageBreak(),Spacer(1,3*mm),P('02 / COLLECTION & DATA','SmallCustom'),P('Rules, versions, refresh, export','TitleCustom'),P('Every namespace in each environment is collected. The global inventory combines all environments.','SubCustom')]
story += [P('Namespace rules','SectionCustom'),P('<b>POST</b> <font name="Courier">/api/environments/:id/namespace-rules</font> · Admin only','BodyCustom')]
story += [P('{<br/>&nbsp; "category": "APPLICATIONS",<br/>&nbsp; "pattern": "team-*",<br/>&nbsp; "appName": "Team apps"<br/>}','CodeBox'),P('Category must be <font name="Courier">CORE</font>, <font name="Courier">OBSERVABILITY</font>, or <font name="Courier">APPLICATIONS</font>. Patterns use <font name="Courier">*</font> as a wildcard; the most specific matching pattern takes priority. Categories are inferred from common namespace names, and rules override the inference immediately. GET and DELETE use the corresponding paths listed in the endpoint index.','BodyCustom')]
story += [P('Components and query filters','SectionCustom'),P('<b>GET</b> <font name="Courier">/api/environments/:environmentId/components</font>','BodyCustom'),P('Optional query parameters: <font name="Courier">category</font>, <font name="Courier">search</font>, and <font name="Courier">namespace</font>. Example: <font name="Courier">?category=APPLICATIONS&amp;search=api</font>. The response contains workload/container image information, tag, digest, category, namespace, and collection time.','BodyCustom')]
story += [P('Refresh and Excel export','SectionCustom'),P('<b>POST</b> <font name="Courier">/api/environments/:environmentId/refresh</font> collects one environment. <b>POST</b> <font name="Courier">/api/environments/refresh-all</font> visits each configured environment sequentially and returns separate success/failure results. Failed runs preserve the last successful snapshot.','BodyCustom'),P('<b>GET</b> <font name="Courier">/api/environments/:environmentId/export.xlsx</font> accepts the same category and search filters; the downloaded workbook matches that filtered workload view.','BodyCustom')]
story += [P('Quick requests','SectionCustom'),P('TOKEN="paste-access-token-here"<br/><br/>All namespaces:<br/>curl -H &quot;Authorization: Bearer $TOKEN&quot; &quot;http://localhost:3000/api/environments/namespaces&quot;<br/><br/>Refresh all environments:<br/>curl -X POST -H &quot;Authorization: Bearer $TOKEN&quot; &quot;http://localhost:3000/api/environments/refresh-all&quot;','CodeBox')]
story += [Spacer(1,3*mm),P('<b>Operational note:</b> Collection requires the configured SSH account, matching pinned host fingerprint, remote kubeconfig path, and Kubernetes read-only permissions. Password authentication is supported.','SmallCustom')]

doc.build(story,onFirstPage=page,onLaterPages=page)
print(OUT)
