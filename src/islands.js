import paths from './island-paths.js';

const names = { SYC: 'Mahé · Seychelles', MUS: 'Mauritius', MDV: 'Maldives' };

// Keep the original marker and geography intact. Only the inset uses a local scale.
export function islandLayer(svg, countryClick, showTooltip, hideTooltip) {
    const layer = svg.append('g').attr('id', 'island-layer');
    return function draw(groups, width, height, zoom, occupied) {
        const radius = Math.min(46, Math.max(21, width / 52) + (zoom - 1) * 4);
        const items = [];
        for (const group of groups) {
            if (group.members.length !== 1) continue;
            const { x, y, city } = group;
            const code = city.country_code;
            if (!paths[code] || x < 0 || x > width || y < 0 || y > height) continue;
            // Try the open ocean to the southeast first, then other directions near edges.
            for (const angle of [25, 65, -25, 115, -65, 155, -155, -115]) {
                const a = angle * Math.PI / 180;
                const cx = x + Math.cos(a) * (radius + 30);
                const cy = y + Math.sin(a) * (radius + 30);
                const pad = radius + 4;
                if (cx < pad || cy < pad || cx + pad > width || cy + pad > height) continue;
                if (occupied.some(([l,t,r,b]) =>
                    cx + pad > l && cx - pad < r && cy + pad > t && cy - pad < b)) continue;
                occupied.push([cx-radius,cy-radius,cx+radius,cy+radius]);
                items.push({ code, cx, cy, x, y, type: city.type });
                break;
            }
        }
        const lenses = layer.selectAll('g').data(items, d => d.code).join(enter => {
            const lens = enter.append('g')
                .on('mouseover', (e,d) => showTooltip(e, names[d.code] + ' · enlarged'))
                .on('mouseout', hideTooltip)
                .on('click', (e,d) => countryClick(e, d.code));
            lens.append('line');
            lens.append('circle');
            lens.append('path').attr('d', d => paths[d.code]);
            return lens;
        });
        lenses.attr('transform', d => `translate(${d.cx},${d.cy})`)
            .attr('data-code', d => d.code).attr('class', d => d.type);
        lenses.select('line').attr('x2', d => d.x - d.cx).attr('y2', d => d.y - d.cy);
        lenses.select('circle').attr('r', radius);
        lenses.select('path').attr('transform', `scale(${radius / 50})`);
    };
}
