// Architectural floor-plan view of the HQ. Pure DOM, no dependencies, no network.
(function () {
  const agents = [
    { id: 'electron-pro', name: 'electron-pro', role: 'Desktop apps · Electron shell & native bridges',
      room: 'workshop', mark: 'E', tone: 'amber', desk: 'Bench 01' },
    { id: 'frontend-developer', name: 'frontend-developer', role: 'UI · React, Vue, Angular interfaces',
      room: 'studio', mark: 'F', tone: 'mint', desk: 'Desk 02' },
  ];

  const rooms = [
    { id: 'studio', label: 'Interface Studio', note: 'Screens, components, accessibility', area: 'studio' },
    { id: 'lobby', label: 'HQ Lobby', note: 'Chief desk · task intake', area: 'lobby' },
    { id: 'workshop', label: 'Native Workshop', note: 'Windows, IPC, packaging', area: 'workshop' },
  ];

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  };

  const plan = document.getElementById('plan');
  rooms.forEach((r, i) => {
    const room = el('section', 'room room--' + r.id);
    room.style.gridArea = r.area;
    room.setAttribute('aria-labelledby', 'h-' + r.id);
    const tag = el('span', 'room__no', 'R' + String(i + 1).padStart(2, '0'));
    const h = el('h2', 'room__name', r.label);
    h.id = 'h-' + r.id;
    room.append(tag, h, el('p', 'room__note', r.note));

    if (r.id === 'lobby') {
      room.append(el('div', 'chief-desk', 'Chief'), el('div', 'door', 'Entrance'));
    }

    agents.filter(a => a.room === r.id).forEach(a => {
      const card = el('article', 'agent agent--' + a.tone);
      card.tabIndex = 0;
      const badge = el('div', 'agent__badge', a.mark);
      badge.setAttribute('aria-hidden', 'true');
      const body = el('div', 'agent__body');
      body.append(el('h3', 'agent__name', a.name), el('p', 'agent__role', a.role),
        el('span', 'agent__desk', a.desk));
      card.append(badge, body);
      room.append(card);
    });
    plan.append(room);
  });

  const legend = document.getElementById('legend');
  agents.forEach(a => {
    const item = el('span', 'legend__item legend__item--' + a.tone, a.mark + ' = ' + a.name);
    legend.append(item);
  });
})();
