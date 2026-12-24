from pathlib import Path
p=Path('tmp/pdfs/create_manual.py')
s=p.read_text(encoding='utf-8-sig')
s=s.replace("p('Guía para administración y personal de garita | 30 de octubre de 2026')", "p('Manual de usuario | Registro de visitas peatonales')")
s=s.replace("p('Abra <b>http://localhost:8080</b> e inicie sesión con su usuario administrador. En el menú lateral, seleccione <b>Visita peatonal</b>. Aparecerá <b>Registro de visita peatonal</b>.')", "p('Abra <b>'+SYSTEM_URL+'</b>. Ingrese su propio usuario y contraseña y pulse <b>Ingresar</b>. En el menú lateral, seleccione <b>Visita peatonal</b>. Aparecerá <b>Registro de visita peatonal</b>.')")
s=s.replace("p('Si no aparece la opción, un superusuario debe revisar <b>Configuracion</b> y habilitar <b>Visita peatonal</b>. La configuración requiere permisos de superusuario.')", "p('Cada persona debe utilizar su cuenta asignada. Si no puede entrar o no aparece Visita peatonal en el menú, comuníquese con el administrador del sistema.')")
s=s.replace("p('Pantalla real del formulario, revisada con la sesión admin. El botón Guardar visita aparece deshabilitado al iniciar.')", "p('Formulario de registro peatonal. El botón Guardar visita aparece deshabilitado al iniciar.')")
s=s.replace('La cámara en vivo requiere HTTPS o localhost; al acceder por una IP local con HTTP, utilice Tomar foto del DPI.', 'Si el navegador no permite abrir la cámara, utilice Tomar foto del DPI.')
a=s.index("p('<font size=\"9\"")
b=s.index('\ndef footer',a)
s=s[:a]+s[b:]
s=s.replace("out=Path('output/pdf/manual-modo-peatonal.pdf')", "import sys\nSYSTEM_URL=sys.argv[1]\nout=Path('output/pdf/manual-modo-peatonal.pdf')")
p.write_text(s,encoding='utf-8')
print('Contenido corregido; pendiente URL real para generar el PDF final.')
