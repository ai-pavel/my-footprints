const key = 'footprints.settings.v1';
let saved;
try {
    saved = JSON.parse(localStorage.getItem(key));
} catch { /* Private browsing or invalid settings. */ }
if (!saved || typeof saved !== 'object' || Array.isArray(saved)) saved = {};

export function remember(name, value) {
    saved[name] = value;
    try { localStorage.setItem(key, JSON.stringify(saved)); } catch { /* Storage is optional. */ }
}

export function restorePreferences() {
    for (const id of ['companion-filter', 'story-speed', 'home-city', 'aviation-toggle', 'routes-toggle', 'grid-toggle']) {
        const input = document.getElementById(id);
        if (input.type === 'checkbox') {
            if (typeof saved[id] === 'boolean') input.checked = saved[id];
        } else if ([...input.options].some(o => o.value === saved[id])) input.value = saved[id];
        input.addEventListener('change', () => remember(id, input.type === 'checkbox' ? input.checked : input.value));
    }
    const trigger = document.querySelector('#projection-select');
    const card = [...document.querySelectorAll('.projection-grid button')].find(c => c.value === saved.projection);
    if (card) {
        trigger.value = card.value;
        trigger.querySelector('span').textContent = card.textContent;
        trigger.querySelector('use').setAttribute('href', 'src/icons.svg#' + card.value);
    }
    trigger.addEventListener('change', () => remember('projection', trigger.value));
}

export function prefersDark() {
    return typeof saved.dark === 'boolean' ? saved.dark : matchMedia('(prefers-color-scheme: dark)').matches;
}
