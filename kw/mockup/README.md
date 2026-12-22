# Makieta interfejsu

Strona z trzema interfejsami naraz (aplikacja Pi, Nextion, panel fizyczny) i modelem 3D tokarki. Wszystko steruje jednym symulatorem H5 (`kw/pi/static/h5sim.js`); aplikacja Pi jest prawdziwa, a nie narysowana.

```
python3 -m http.server 8098 --directory kw     # potem http://127.0.0.1:8098/mockup/
node kw/mockup/build.mjs <folder>              # jeden folder do publikacji
```

`kwui.js` to przepisany na JS `h5/kw_ui.cpp`: przy zmianie firmware trzeba zmienić oba.
