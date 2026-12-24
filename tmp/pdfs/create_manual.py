from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Image, PageBreak
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib import colors
from reportlab.lib.utils import ImageReader
from pathlib import Path
import sys
SYSTEM_URL=sys.argv[1]
out=Path('output/pdf/manual-modo-peatonal.pdf')
styles=getSampleStyleSheet()
styles.add(ParagraphStyle(name='TitleX',fontName='Helvetica-Bold',fontSize=27,leading=32,textColor=colors.HexColor('#14364c'),spaceAfter=18))
styles['BodyText'].fontSize=11
styles['BodyText'].leading=16
styles['BodyText'].spaceAfter=10
styles['Heading2'].textColor=colors.HexColor('#167b85')
story=[]
def p(t): story.append(Paragraph(t,styles['BodyText']))
def h(t): story.append(Paragraph(t,styles['Heading2']))
def page(): story.append(PageBreak())
story.append(Paragraph('GaritaApp<br/>Manual del modo peatonal',styles['TitleX']))
p('Manual de usuario | Registro de visitas peatonales')
p('Registre el ingreso de personas a pie mediante una foto del frente del DPI. Revise la lectura automática, indique el residente que recibe la visita y guarde el ingreso.')
h('1. Entrar y abrir el módulo')
p('Abra <b>'+SYSTEM_URL+'</b>. Ingrese su propio usuario y contraseña y pulse <b>Ingresar</b>. En el menú lateral, seleccione <b>Visita peatonal</b>. Aparecerá <b>Registro de visita peatonal</b>.')
p('Cada persona debe utilizar su cuenta asignada. Si no puede entrar o no aparece Visita peatonal en el menú, comuníquese con el administrador del sistema.')
img='tmp/pdfs/peatonal.png'
w,hh=ImageReader(img).getSize()
story.append(Image(img,width=480,height=480*hh/w))
p('Formulario de registro peatonal. El botón Guardar visita aparece deshabilitado al iniciar.')
page()
h('2. Capturar el frente del DPI')
p('<b>Con cámara en vivo:</b> pulse <b>Abrir cámara</b>. Si el navegador lo solicita, permita el acceso a la cámara. Seleccione la cámara disponible, coloque el DPI completo dentro del marco y pulse <b>Capturar y leer</b>.')
p('<b>Con teléfono, tablet o imagen guardada:</b> pulse <b>Tomar foto del DPI</b>. Tome la fotografía o elija una imagen del dispositivo. Esta opción también sirve cuando la cámara en vivo no está disponible.')
p('Use buena luz, enfoque y evite reflejos. El frente del documento debe verse completo y con texto legible. Si el navegador no permite abrir la cámara, utilice Tomar foto del DPI.')
h('3. Ajustar la imagen y leer')
p('Cuando aparezca el encuadre, incluya todo el DPI. Use <b>Girar</b> para rotarlo, <b>Inclinar -1° / +1°</b> para enderezarlo y <b>+ / -</b> para acercar o alejar. Pulse <b>Usar recorte y leer</b>. Espere a que termine el indicador de lectura.')
p('<b>Reintentar lectura:</b> analiza otra vez la misma foto y respeta los campos corregidos a mano.<br/><b>Ajustar encuadre:</b> permite corregir el recorte de la foto actual.<br/><b>Tomar otra foto:</b> permite reemplazar la imagen. Una foto nueva limpia los datos del DPI anterior y conserva el residente seleccionado.')
h('4. Revisar todos los datos')
p('Compare cada campo con el documento original. La lectura automática puede estar incompleta o equivocada; corrija manualmente los campos señalados o pendientes antes de guardar.')
p('<b>Obligatorios:</b> Primer nombre, Primer apellido, DPI / CUI de exactamente 13 dígitos y Fecha de nacimiento válida, sin fecha futura.<br/><b>Opcionales:</b> Otros nombres y Otros apellidos.')
p('Aunque complete los datos manualmente, debe adjuntar la foto del DPI. No se requiere placa, licencia ni cono para una visita peatonal.')
page()
h('5. Seleccionar el residente y guardar')
p('En <b>¿A quién visita?</b>, abra el selector y busque por nombre o código de casa. Seleccione al residente correcto y compruebe la <b>Dirección</b> que aparece automáticamente. El listado incluye residentes activos.')
p('Con la fotografía lista y la lectura terminada, pulse <b>Guardar visita</b>. Si el formulario señala errores, corríjalos y vuelva a guardar. No considere registrado el ingreso hasta que aparezca el detalle de la visita.')
p('El sistema guarda la foto del DPI, los datos del visitante, el residente, la fecha y hora de ingreso y el usuario que realizó el registro. Identifica el ingreso como <b>Peatonal</b> y abre su detalle.')
p('<b>Cancelar</b> vuelve al inicio. Antes de guardar, evite cerrar o recargar la página: la foto y los datos permanecen en el formulario y todavía no constituyen un ingreso registrado.')
h('6. Consultar y registrar la salida')
p('Abra <b>Visitas del día</b>, seleccione <b>Peatonal</b> en el filtro de tipo de visita y aplique los filtros. Localice al visitante y abra el icono <b>Salida Visitante</b>. Revise su identidad y residente; pulse <b>Egreso de Visitante</b> cuando se retire.')
p('Para consultas históricas, use <b>Visitas por fecha</b> o <b>Visitas por residente</b>. Indique el período y, cuando corresponda, el residente; filtre el tipo <b>Peatonal</b>. Los filtros se conservan al exportar Excel o PDF.')
h('Solución de problemas')
p('<b>No abre la cámara:</b> revise los permisos del navegador y si otra aplicación la ocupa. Como alternativa, use Tomar foto del DPI.<br/><b>Lectura incorrecta:</b> mejore luz y enfoque, ajuste el encuadre, reintente o corrija manualmente.<br/><b>No aparece el residente:</b> confirme su nombre o código y solicite revisar que esté activo.<br/><b>No permite guardar:</b> compruebe foto, campos obligatorios, CUI de 13 dígitos y residente.<br/><b>Error al guardar:</b> el formulario conserva los datos; revise la conexión y reintente cuando el servicio esté disponible.')

def footer(c,d):
 c.setStrokeColor(colors.HexColor('#d7e2e8')); c.line(42,40,553,40)
 c.setFont('Helvetica',9); c.setFillColor(colors.HexColor('#64748b')); c.drawString(42,26,'GaritaApp | Uso del modo peatonal'); c.drawRightString(553,26,str(d.page))
SimpleDocTemplate(str(out),pagesize=(595,842),rightMargin=42,leftMargin=42,topMargin=42,bottomMargin=54).build(story,onFirstPage=footer,onLaterPages=footer)
print(out.resolve())
