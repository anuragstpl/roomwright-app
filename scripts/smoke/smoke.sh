#!/usr/bin/env bash
# Smoke test on an emulator or simulator: start a two-bed flat, select, move and rotate the
# sofa, add a window, draw a room, add a bed from the library, the 3D view, the plans list,
# the three exports (PDF, picture, room sizes) and reopening the app.
PKG=com.anuragstpl.roomwright
source "$(dirname "$0")/${SMOKE_HEAD:-head.sh}"
IOS=0; [ "${SMOKE_HEAD:-head.sh}" = ios-head.sh ] && IOS=1
shot 01-empty
connect
W='const w=ms=>new Promise(r=>setTimeout(r,ms)); const $=id=>document.getElementById(id);'
js "JSON.stringify({banner: getComputedStyle(document.documentElement).getPropertyValue('--banner'), top: getComputedStyle(document.documentElement).getPropertyValue('--top'), empty: document.getElementById('proj-list').innerText.slice(0,60)})"
js "(async()=>{$W \$('btn-new-2').click(); await w(700); \$('np-name').value='Flat 4B'; \$('np-unit-metric').click(); \$('np-create').click(); await w(2000); return JSON.stringify(window.__rw.state()) + ' | ' + \$('ed-sub').innerText})()"
sleep 2; shot 02-editor
js "(async()=>{$W return await window.__rw.gesture([[230,380]]) + ' | ' + \$('sel-card').innerText.replace(/\n/g,' ')})()"
shot 03-sofa-selected
js "(async()=>{$W await window.__rw.gesture([[230,380],[240,372],[252,362],[262,352]]); \$('sel-rotate').click(); await w(300); const s=window.__rw.plan().items.find(i=>i.kind==='sofa3'); return 'sofa at '+s.x+','+s.y+' rot '+s.rot})()"
js "(async()=>{$W \$('tool-doors').click(); await w(300); \$('ok-window').click(); await w(200); return await window.__rw.gesture([[840,560]])})()"
shot 04-window-added
js "(async()=>{$W \$('tool-rooms').click(); await w(300); \$('zoom-out').click(); await w(300); return await window.__rw.gesture([[840,0],[900,80],[1000,200],[1100,300]]) + ' | ' + \$('ed-sub').innerText})()"
shot 05-room-drawn
js "(async()=>{$W \$('tool-furniture').click(); await w(800); \$('lib-cat-bedroom').click(); await w(400); return \$('lib-grid').innerText.replace(/\n/g,' ').slice(0,200)})()"
shot 06-library
js "(async()=>{$W \$('lib-item-bed_single').click(); await w(900); return JSON.stringify(window.__rw.state())})()"
js "(async()=>{$W \$('ed-3d').click(); await w(1500); \$('v3-left').click(); await w(800); return \$('v3-title').innerText + ' | svg ' + (\$('v3-view').innerHTML.length)})()"
shot 07-3d
js "(async()=>{$W \$('v3-room-r1').click(); await w(800); \$('v3-wall-sage').click(); await w(800); return \$('v3-title').innerText + ' | wall ' + window.__rw.plan().wallColor})()"
shot 08-3d-living
js "(async()=>{$W \$('v3-back').click(); await w(500); \$('ed-back').click(); await w(1500); return \$('proj-list').innerText.replace(/\n/g,' ')})()"
shot 09-plans
js "(async()=>{$W document.querySelector('[data-open]').click(); await w(1500); \$('ed-3d').click(); await w(1200); \$('x-pdf').click(); await w(4000); return 'pdf share'})()"
shot 10-pdf-share
if [ "$IOS" = 0 ]; then
  adb shell input keyevent KEYCODE_BACK; sleep 2
  js "(async()=>{$W \$('x-image').click(); await w(600); \$('xi-3d').click(); await w(5000); return 'picture share'})()"
  shot 11-picture-share
  adb shell input keyevent KEYCODE_BACK; sleep 2
  js "(async()=>{$W \$('x-csv').click(); await w(3000); return 'csv share'})()"
  shot 12-csv-share
  adb shell input keyevent KEYCODE_BACK; sleep 2
  adb shell run-as "$PKG" ls -la cache/share 2>/dev/null | tee -a "$OUT/js.log"
fi
adb shell am force-stop "$PKG"; sleep 2
adb shell am start -W -n "$PKG/.MainActivity"; sleep 10
connect
js "(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms)); const t=document.getElementById('proj-list').innerText.replace(/\n/g,' '); document.querySelector('[data-open]')?.click(); await w(1500); return t + ' | ' + JSON.stringify(window.__rw.state())})()"
shot 13-reopened
finish
