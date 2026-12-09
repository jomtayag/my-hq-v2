"""Small desktop helper for CapCut (no computer-use needed): screenshots and clicks.

Usage:
  python src/desk.py shot [out.png]            full-screen screenshot (1920x1080 coords)
  python src/desk.py focus "CapCut"            bring a window whose title contains text to front
  python src/desk.py click X Y [double|right]
  python src/desk.py move X Y
  python src/desk.py type "text"
  python src/desk.py key enter|esc|ctrl+a ...
  python src/desk.py scroll X Y AMOUNT          (+ up, - down)
  python src/desk.py drag X1 Y1 X2 Y2
  python src/desk.py windows                    list window titles
Move the mouse into a screen corner to abort (pyautogui failsafe).
"""
import ctypes
import sys
import time

try:
    ctypes.windll.shcore.SetProcessDpiAwareness(2)  # real pixels on scaled displays
except Exception:
    pass

import pyautogui
import pygetwindow as gw

pyautogui.PAUSE = 0.25
pyautogui.FAILSAFE = True
SHOT = r'C:\laragon\www\my-hq-v2\workspace\product-ad\calib\desk.png'


def main(a):
    cmd = a[0]
    if cmd == 'shot':
        out = a[1] if len(a) > 1 else SHOT
        pyautogui.screenshot(out)
        print(out, pyautogui.size())
    elif cmd == 'windows':
        for t in gw.getAllTitles():
            if t.strip():
                print(t)
    elif cmd == 'focus':
        ws = [w for w in gw.getAllWindows() if a[1].lower() in w.title.lower()]
        if not ws:
            sys.exit(f'no window with "{a[1]}"')
        w = ws[0]
        if w.isMinimized:
            w.restore()
        try:
            w.activate()
        except Exception:
            w.minimize(); w.restore()
        if not w.isMaximized:
            w.maximize()
        time.sleep(1)
        print('focused', w.title)
    elif cmd == 'click':
        x, y = int(a[1]), int(a[2])
        kind = a[3] if len(a) > 3 else 'left'
        if kind == 'double':
            pyautogui.doubleClick(x, y)
        elif kind == 'right':
            pyautogui.rightClick(x, y)
        else:
            pyautogui.click(x, y)
    elif cmd == 'move':
        pyautogui.moveTo(int(a[1]), int(a[2]))
    elif cmd == 'type':
        pyautogui.write(a[1], interval=0.03)
    elif cmd == 'key':
        for k in a[1:]:
            pyautogui.hotkey(*k.split('+'))
    elif cmd == 'scroll':
        pyautogui.moveTo(int(a[1]), int(a[2]))
        pyautogui.scroll(int(a[3]))
    elif cmd == 'drag':
        pyautogui.moveTo(int(a[1]), int(a[2]))
        pyautogui.dragTo(int(a[3]), int(a[4]), duration=0.8, button='left')
    else:
        sys.exit('unknown command')


if __name__ == '__main__':
    main(sys.argv[1:])
