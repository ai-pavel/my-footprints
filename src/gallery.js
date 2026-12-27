import { makeView, initialRotation } from './projections.mjs';

function preview(button, features, home, grid) {
    const type = button.value;
    const view = makeView(d3, type, 960, 600, initialRotation(type), home);
    const svg = d3.select(button).insert('svg', ':first-child')
        .attr('viewBox', '0 0 960 600').attr('aria-hidden', true);
    const circles = view.circles;
    if (type === 'flat') circles.push({ x: 480, y: 300, radius: 600 * Math.PI / 6.5 });
    if (circles.length) {
        svg.selectAll('circle').data(circles).join('circle').attr('class', 'mini-ocean')
            .attr('cx', c => c.x).attr('cy', c => c.y).attr('r', c => c.radius);
    } else {
        svg.append('path').attr('class', 'mini-ocean').attr('d', view.path({type:'Sphere'}));
    }
    svg.append('path').attr('class','mini-grid').attr('d',view.gridPath(grid));
    svg.append('g').selectAll('path').data(features).join('path')
        .attr('d', view.path).attr('class', 'mini-land');
    for (const {x,y,radius} of circles) {
        if (view.globe) {
            svg.append('circle').attr('cx',x).attr('cy',y).attr('r',radius).attr('fill','url(#sphere-light)');
        } else if (type === 'home') {
            for (const km of [5000,10000,15000]) {
                svg.append('circle').attr('cx',x).attr('cy',y).attr('r',radius*km/(6371*Math.PI))
                    .attr('class','mini-ring');
            }
            svg.append('circle').attr('cx',x).attr('cy',y).attr('r',14).attr('class','origin');
        }
    }
}

export function setupGallery({ grid, gridToggle, getHome, getCountries, loadFeatures, onChange }) {
    const dialog = document.querySelector('#projection-gallery');
    const trigger = document.querySelector('#projection-select');
    const cards = [...dialog.querySelectorAll('.projection-grid button')];

    function refresh() {
        if (!dialog.open) return;
        d3.select(dialog).selectAll('.mini-grid').attr('display', gridToggle.checked ? null : 'none');
        const countries = getCountries();
        d3.select(dialog).selectAll('.mini-land')
            .attr('data-visit', f => countries.get(f.code) || null);
    }

    trigger.disabled = false;
    trigger.onclick = async () => {
        const selected = cards.find(card => card.value === trigger.value);
        for (const card of cards) card.setAttribute('aria-pressed', card === selected);
        dialog.showModal();
        selected.focus();
        try {
            const features = await loadFeatures();
            if (!dialog.open) return;
            for (const card of cards) {
                // Only the local azimuthal view changes when a different home is selected.
                const key = card.value === 'home' ? getHome().join(',') : card.value;
                if (card.dataset.preview === key) continue;
                card.querySelector('svg')?.remove();
                preview(card, features, getHome(), grid);
                card.dataset.preview = key;
            }
            refresh();
        } catch (error) {
            // The text buttons remain usable if the low-resolution map fails to load.
            console.error(error);
        }
    };
    for (const card of cards) {
        card.onclick = () => {
            dialog.close();
            if (card.value === trigger.value) return;
            trigger.value = card.value;
            trigger.querySelector('span').textContent = card.textContent;
            trigger.querySelector('use').setAttribute('href', 'src/icons.svg#' + card.value);
            trigger.dispatchEvent(new Event('change'));
            onChange();
        };
    }
    dialog.querySelector('.close-btn').onclick = () => dialog.close();
    dialog.onclick = event => {
        if (event.target !== dialog) return;
        const box = dialog.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right ||
            event.clientY < box.top || event.clientY > box.bottom) dialog.close();
    };
    return { refresh };
}
