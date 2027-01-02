import { createStory } from './story.js';
import { remember, restorePreferences, prefersDark } from './settings.js';
import { formatKm, kilometres } from './routes.js';
import { snapshot, mapCode, residenceCities, routeJourney } from './model.mjs';
import { createMap } from './map.js';

d3.json("data/data.json").then((data) => {
    function icon(name) {
        return `<svg class="icon" aria-hidden="true"><use href="src/icons.svg#${name}"/></svg>`;
    }

    function setButton(button, name, label) {
        button.querySelector('use').setAttribute('href', 'src/icons.svg#' + name);
        button.setAttribute('aria-label', label);
        button.title = label;
    }

    const approximate = `<span title="Approximate" role="img" aria-label="Approximate">${icon('approximate')}</span>`;
    let state, timelineSteps, playInterval, statsDirty;

    // --- HELPERS ---
    // Custom Flag Mapper
    const iso3toFlag = {
        // Standard
        "HKG": "🇭🇰", "MAC": "🇲🇴", "QAT": "🇶🇦", "ARG": "🇦🇷", "SRB": "🇷🇸", "TUR": "🇹🇷", "CHN": "🇨🇳",
        "USA": "🇺🇸", "SYC": "🇸🇨", "GEO": "🇬🇪", "ITA": "🇮🇹", "JOR": "🇯🇴", "EGY": "🇪🇬", "MUS": "🇲🇺", 
        "MAR": "🇲🇦", "MDV": "🇲🇻", "ESP": "🇪🇸", "FRA": "🇫🇷", "MCO": "🇲🇨", "IRL": "🇮🇪", "ARE": "🇦🇪", 
        "RUS": "🇷🇺", "CYP": "🇨🇾", "NLD": "🇳🇱", "GRC": "🇬🇷", "DEU": "🇩🇪", "BEL": "🇧🇪", "PSE": "🇵🇸", 
        "ISR": "🇮🇱", "BHR": "🇧🇭", "FIN": "🇫🇮", "CZE": "🇨🇿", "NOR": "🇳🇴", "DNK": "🇩🇰", "UKR": "🇺🇦", 
        "KOR": "🇰🇷", "CHE": "🇨🇭", "LTU": "🇱🇹", "MLT": "🇲🇹",
        // UK Subdivisions
        "ENG": "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "SCT": "🏴󠁧󠁢󠁳󠁣󠁴󠁿", "WLS": "🏴󠁧󠁢󠁷󠁬󠁳󠁿", "NIR": "🇬🇧", "GBR": "🇬🇧",
        // Special
        "NCY": "🏴‍☠️"
    };

    function getFlag(code) {
        return iso3toFlag[code] || "🏳️";
    }

    const companionTypes = {
        "solo":    { icon: icon("solo"), label: "Solo" },
        "partner": { icon: icon("partner"), label: "Couple" },
        "family":  { icon: icon("family"), label: "Family" }
    };

    function getCompanion(type) {
        return companionTypes[type] || companionTypes["solo"];
    }

    const continentTotals = {
        "Europe": 44, "Asia": 48, "Africa": 54,
        "North America": 23, "South America": 12, "Oceania": 14
    };

    // --- TIMELINE LOGIC ---
    function initTimeline() {
        const dateSet = new Set();
        const now = new Date();
        const currentYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        
        // Always include "Now" so the slider can reach the end
        dateSet.add(currentYM);

        for (const event of routeJourney(data.travels)) {
            if (!event.location.exclude_from_stats || event.returning) dateSet.add(event.date.slice(0,7));
        }
        data.flightData.forEach(f => f.types.forEach(v => dateSet.add(v.date.slice(0, 7))));
        // Convert to array and sort chronologically
        timelineSteps = Array.from(dateSet).sort();
        
        // Add one month prior to start to animate the first appearance
        if (timelineSteps.length > 0) {
            const firstYM = timelineSteps[0];
            const [y, m] = firstYM.split('-').map(Number);
            const prevDate = new Date(y, m - 2); // m is 1-based, JS Date month is 0-based. So m-1 is current, m-2 is prev.
            const prevYM = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
            timelineSteps.unshift(prevYM);
        }
        
        const slider = document.getElementById("time-slider");
        slider.min = 0;
        slider.max = timelineSteps.length - 1;
        slider.value = timelineSteps.length - 1; // Default to end
        
        // Initial set
        handleSliderChange();
    }

    function handleSliderChange() {
        const sliderVal = parseInt(document.getElementById("time-slider").value);
        const ymStr = timelineSteps[sliderVal];
        
        if (!ymStr) return;
        const [year, month] = ymStr.split('-').map(Number);
        updateTimelineLabel(new Date(year, month - 1, 1));
        const companion = document.querySelector('#companion-filter').value;
        state = snapshot(data, ymStr, companion);
        state.events = routeJourney(data.travels, companion, ymStr);
        document.querySelector('#story-start').disabled = !state.events.length;
        updateRouteInfo();
        closeSidebar();
        hideTooltip();
        map.update(state);
        statsDirty = true;
        if (document.querySelector('#stats-overlay').classList.contains('visible')) renderStats();
    }

    function updateTimelineLabel(date) {
        const options = { year: 'numeric', month: 'long' };
        document.getElementById("current-date-label").textContent = date.toLocaleDateString('en-US', options);
    }

    function togglePlay() {
        const btn = document.getElementById("play-pause-btn");
        const slider = document.getElementById("time-slider");
        
        if (playInterval) {
            // Pause
            clearInterval(playInterval);
            playInterval = null;
            setButton(btn, 'play', 'Play history');
        } else {
            // Play
            setButton(btn, 'pause', 'Pause history');
            
            // If already at end, restart
            if (parseInt(slider.value) >= parseInt(slider.max)) {
                slider.value = 0;
                handleSliderChange();
            }

            playInterval = setInterval(() => {
                let val = parseInt(slider.value);
                if (val < slider.max) {
                    slider.value = val + 1;
                    handleSliderChange();
                } else {
                    clearInterval(playInterval);
                    playInterval = null;
                    setButton(btn, 'play', 'Play history');
                }
            }, 600); // Slower speed so jumps are visible (600ms)
        }
    }

    function updateRouteInfo() {
        const info = document.querySelector('#route-info');
        info.hidden = !document.querySelector('#routes-toggle').checked;
        const legs = state.events.filter(e => e.from);
        const km = d3.sum(legs, kilometres);
        info.textContent = legs.length
            ? formatKm(km) + ' · Estimated distance including returns to base. Actual travel may differ.'
            : 'No routes in this selection.';
    }

    document.querySelector('#routes-toggle').addEventListener('change', () => {
        updateRouteInfo();
        map.update(state);
    });

    function toggleAviation() {
        map.update(state);
    }

    function toggleControls() {
        const body = document.getElementById("controls-body");
        const header = document.getElementById("controls-trigger");
        const open = body.classList.toggle("open");
        body.inert = !open;
        header.classList.toggle("open", open);
        header.setAttribute("aria-expanded", open);
    }

    function countryClick(e, code) {
        const cities = state.cities.filter(c => mapCode(c.country_code) === code);
        if (!cities.length) return;
        e.stopPropagation();
        showVisits(cities, code === 'GBR' ? 'United Kingdom' : cities[0].country_name, code);
    }

    function cityClick(members) {
        const cities = members.map(m => m.city);
        showVisits(cities, cities.length > 1 ? 'Nearby cities' : null, cities[0].country_code);
    }

    function showVisits(cities, title, code) {
        const visits = cities.flatMap(c => c.visits).sort((a,b) => b.date.localeCompare(a.date));
        openSidebar({ ...cities[0], visits, country_code: code,
            country_name: title || cities[0].country_name,
            type: title ? 'country_aggregation' : cities[0].type });
    }

    // --- UI ---
    const tooltip = document.getElementById('tooltip');
    function showTooltip(event, text) {
        if(!text) return;
        tooltip.textContent = text;
        tooltip.style.opacity = 1;
        tooltip.style.left = (event.pageX + 10) + 'px';
        tooltip.style.top = (event.pageY - 20) + 'px';
    }
    function hideTooltip() { tooltip.style.opacity = 0; }
    
    function openSidebar(data) {
        const sb = document.getElementById('sidebar');
        const title = document.getElementById('sidebar-title');
        const body = document.getElementById('sidebar-body');
        
        const countryName = data.country_name || data.country; 
        const titleText = data.type === 'country_aggregation' ? countryName : `${data.city}, ${countryName}`;
        
        const code = data.country_code || (data.visits && data.visits[0] ? data.visits[0].code : null);
        
        title.textContent = `${getFlag(code)} ${titleText}`;
        sb.classList.add('open');
        
        let html = '';
        data.visits.forEach(v => {
            const badgeClass = v.type; 
            const badgeLabel = v.badge_label || (v.type.charAt(0).toUpperCase() + v.type.slice(1));
            const cityHtml = data.type === 'country_aggregation' ? `<span class="city-label">${v.city}</span>` : '';
            
            let dateDisplay = v.custom_date_label 
                ? v.custom_date_label 
                : `${v.date} ${v.end_date ? '- ' + v.end_date : ''}`;

            if (v.approximate) {
                dateDisplay += approximate;
            }

            const comp = getCompanion(v.companion);
            html += `
                <div class="visit-card">
                    ${cityHtml}
                    <div style="display:flex; justify-content:space-between; margin-bottom:5px; align-items:center;">
                        <strong>${dateDisplay}</strong>
                        <span class="badge ${badgeClass}">${badgeLabel}</span>
                    </div>
                    <div style="font-size:0.85rem; color:var(--text-light);">${comp.icon} ${comp.label}</div>
                </div>
            `;
        });
        body.innerHTML = html;
        document.getElementById('stats-overlay').classList.remove('visible');
    }
    
    function closeSidebar() { document.getElementById('sidebar').classList.remove('open'); }
    function toggleStatsPanel() {
        if (document.getElementById('stats-overlay').classList.toggle('visible') && statsDirty) renderStats();
        closeSidebar();
    }
    d3.select("#map-container").on("click", () => { closeSidebar(); document.getElementById('stats-overlay').classList.remove('visible'); });

    function applyTheme(dark) {
        document.body.dataset.theme = dark ? 'dark' : 'light';
        setButton(document.querySelector('#theme-toggle-icon'), dark ? 'sun' : 'moon',
            dark ? 'Switch to light theme' : 'Switch to dark theme');
    }

    applyTheme(prefersDark());
    function toggleTheme() {
        applyTheme(document.body.dataset.theme !== 'dark');
        remember('dark', document.body.dataset.theme === 'dark');
    }

    // --- STATS ---
    function renderStats() {
        statsDirty = false;
        const travels = state.travels.filter(t => !t.exclude_from_stats);
        const flightData = state.flights;
        const uniqueCountries = new Set(travels.map(t => t.country_name));
        const totalTrips = travels.filter(t => t.type !== 'residence').reduce((acc, t) => acc + t.visits.length, 0);
        
        // UPDATED: Calculate Unique Years INCLUDING residences
        const uniqueYears = new Set();
        travels.forEach(t => {
            if (t.exclude_from_stats) return; 
            
            t.visits.forEach(v => {
                if (v.date) uniqueYears.add(v.date.split('-')[0]);
            });
        });

        const totalWorldCountries = 195;
        const percentage = ((uniqueCountries.size / totalWorldCountries) * 100).toFixed(1);

        document.getElementById('stat-countries').textContent = uniqueCountries.size;
        document.getElementById('stat-trips').textContent = totalTrips;
        document.getElementById('stat-percentage').textContent = percentage + "%";
        document.getElementById('stat-years').textContent = uniqueYears.size; // Update new stat

        // -- Companion Stats --
        const companionCounts = { solo: 0, partner: 0, family: 0 };
        travels.forEach(t => {
            if (t.exclude_from_stats) return;
            const comp = t.companion || "solo";
            const visitCount = t.type !== 'residence' ? t.visits.length : 0;
            companionCounts[comp] = (companionCounts[comp] || 0) + visitCount;
        });
        const companionTotal = Object.values(companionCounts).reduce((a, b) => a + b, 0);
        const compContainer = document.getElementById('companion-stats');
        compContainer.innerHTML = Object.entries(companionTypes).map(([key, info]) => {
            const count = companionCounts[key] || 0;
            const pct = companionTotal ? ((count / companionTotal) * 100).toFixed(0) : 0;
            return `<div style="text-align:center;">
                <div style="font-size:1.8rem;">${info.icon}</div>
                <div style="font-size:1.2rem; font-weight:700; color:var(--text-color);">${count}</div>
                <div style="font-size:0.8rem; color:var(--text-light);">${info.label} (${pct}%)</div>
            </div>`;
        }).join('');

        // -- Companion Country Stats --
        const companionCountries = { solo: new Set(), partner: new Set(), family: new Set() };
        travels.forEach(t => {
            if (t.exclude_from_stats || t.type === 'residence') return;
            const comp = t.companion || "solo";
            companionCountries[comp].add(t.country_code);
        });
        const companionCountryTotal = new Set([...companionCountries.solo, ...companionCountries.partner, ...companionCountries.family]).size;
        const compCountryContainer = document.getElementById('companion-country-stats');
        compCountryContainer.innerHTML = Object.entries(companionTypes).map(([key, info]) => {
            const count = companionCountries[key].size;
            const pct = companionCountryTotal ? ((count / companionCountryTotal) * 100).toFixed(0) : 0;
            return `<div style="text-align:center;">
                <div style="font-size:1.8rem;">${info.icon}</div>
                <div style="font-size:1.2rem; font-weight:700; color:var(--text-color);">${count}</div>
                <div style="font-size:0.8rem; color:var(--text-light);">${info.label} (${pct}%)</div>
            </div>`;
        }).join('');

        // -- Cardinal Extremes Logic --
        let maxLat = -90, minLat = 90, maxLon = -180, minLon = 180;
        let northPlace, southPlace, eastPlace, westPlace;

        travels.forEach(t => {
            const [lon, lat] = t.coordinates;
            if (lat > maxLat) { maxLat = lat; northPlace = t; }
            if (lat < minLat) { minLat = lat; southPlace = t; }
            if (lon > maxLon) { maxLon = lon; eastPlace = t; }
            if (lon < minLon) { minLon = lon; westPlace = t; }
        });

        const formatCoord = (val, type) => {
            if (type === 'lat') return Math.abs(val).toFixed(2) + '° ' + (val >= 0 ? 'N' : 'S');
            return Math.abs(val).toFixed(2) + '° ' + (val >= 0 ? 'E' : 'W');
        };

        // Grid Area classes (cardinal-north, cardinal-south, etc.)
        const extremeHtml = !travels.length ? "No visits in this selection" : `
            <div class="cardinal-item cardinal-north">
                <div class="cardinal-label">Northernmost ${icon('direction')}</div>
                <div class="cardinal-val">${getFlag(northPlace.country_code)} ${northPlace.city}, ${northPlace.country_name}</div>
                <div class="cardinal-coords">${formatCoord(maxLat, 'lat')}, ${formatCoord(northPlace.coordinates[0], 'lon')}</div>
            </div>
            <div class="cardinal-item cardinal-south">
                <div class="cardinal-label">Southernmost ${icon('direction')}</div>
                <div class="cardinal-val">${getFlag(southPlace.country_code)} ${southPlace.city}, ${southPlace.country_name}</div>
                <div class="cardinal-coords">${formatCoord(minLat, 'lat')}, ${formatCoord(southPlace.coordinates[0], 'lon')}</div>
            </div>
            <div class="cardinal-item cardinal-east">
                <div class="cardinal-label">Easternmost ${icon('direction')}</div>
                <div class="cardinal-val">${getFlag(eastPlace.country_code)} ${eastPlace.city}, ${eastPlace.country_name}</div>
                <div class="cardinal-coords">${formatCoord(maxLon, 'lon')}, ${formatCoord(eastPlace.coordinates[1], 'lat')}</div>
            </div>
            <div class="cardinal-item cardinal-west">
                <div class="cardinal-label">Westernmost ${icon('direction')}</div>
                <div class="cardinal-val">${getFlag(westPlace.country_code)} ${westPlace.city}, ${westPlace.country_name}</div>
                <div class="cardinal-coords">${formatCoord(minLon, 'lon')}, ${formatCoord(westPlace.coordinates[1], 'lat')}</div>
            </div>
        `;
        document.getElementById('cardinal-stats').innerHTML = extremeHtml;

        // -- Aviation Log --
        const flightCodeMap = { "Larnaca": "CYP", "New York": "USA", "Mauritius": "MUS", "Headcorn": "ENG" };
        const flightContainer = document.getElementById('flight-stats');
        const allFlights = flightData.flatMap(f => f.types.map(t => ({ city: f.city, ...t })));
        allFlights.sort((a, b) => a.date.localeCompare(b.date));
        flightContainer.innerHTML = allFlights.map(t => {
            const code = flightCodeMap[t.city] || "";
            const d = new Date(t.date + 'T00:00:00');
            const dateStr = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
            return `<div class="location-tag" style="justify-content:space-between;">
                <span>${getFlag(code)} ${t.city} ${icon(t.mode === 'heli' ? 'heli' : 'plane')} ${t.mode === 'heli' ? 'Helicopter' : 'Plane'}</span>
                <span style="font-size:0.8rem; color:var(--text-light);">${dateStr}</span>
            </div>`;
        }).join('');

        if (!allFlights.length) flightContainer.textContent =
            document.querySelector('#companion-filter').value === 'all'
                ? 'No flights in this period' : 'No flights recorded for this companion. Flights without companion data are hidden.';

        // -- Yearly Breakdown --
        const tripsByYear = {};
        travels.forEach(t => {
            if (t.exclude_from_stats) return; 
            
            t.visits.forEach(v => {
                const year = v.date.split('-')[0];
                if(year === 'Present') return;
                if (!tripsByYear[year]) tripsByYear[year] = [];
                tripsByYear[year].push({ city: t.city, country: t.country_name, code: t.country_code, date: v.date, order: v.order, type: t.type, companion: t.companion, custom_date_label: t.custom_date_label, approximate: v.approximate });
            });
        });

        const yearStatsContainer = document.getElementById('year-stats');
        yearStatsContainer.innerHTML = '';
        Object.keys(tripsByYear).sort().reverse().forEach((year) => {
            const trips = tripsByYear[year];
            // Newest first; stops sharing a date keep their recorded sequence, latest on top.
            trips.sort((a, b) => b.date.localeCompare(a.date) || (b.order ?? 0) - (a.order ?? 0));
            const wrapper = document.createElement('div');
            wrapper.className = 'accordion-item';
            const innerList = trips.map(t => {
                let dateText = t.custom_date_label ? t.custom_date_label : t.date;
                if (t.approximate) {
                    dateText = approximate + dateText;
                }
                const labelled = (name, label) => `<span title="${label}" role="img" aria-label="${label}">${icon(name)}</span>`;
                const residence = t.type === 'residence' ? ' ' + labelled('home', 'Residence') : '';
                const comp = getCompanion(t.companion);
                const companion = labelled(t.companion in companionTypes ? t.companion : 'solo', comp.label);
                return `
                <div class="trip-entry"><span>${getFlag(t.code)} ${t.city}, ${t.country}${residence}</span><span style="font-size:0.8rem; white-space:nowrap"><span style="opacity:0.7">${dateText}</span> ${companion}</span></div>
            `}).join('');
            wrapper.innerHTML = `
                <div class="accordion-header" onclick="toggleAccordion('year-${year}')"><span>${year}</span><span>${trips.length} trips</span></div>
                <div id="year-${year}" class="accordion-body">${innerList}</div>
            `;
            yearStatsContainer.appendChild(wrapper);
        });

        // -- Continents --
        const continents = ['Europe', 'Asia', 'Africa', 'North America', 'South America', 'Oceania'];
        const contStats = document.getElementById('continent-stats');
        contStats.innerHTML = '';
        continents.forEach((cont, i) => {
            const continentTravels = travels.filter(t => t.continent === cont);
            const uniqueMap = new Map();
            continentTravels.forEach(t => {
                if(!uniqueMap.has(t.country_name)) {
                    uniqueMap.set(t.country_name, t.country_code);
                }
            });
            
            const sortedCountries = Array.from(uniqueMap.entries())
                .map(([name, code]) => ({ name, code }))
                .sort((a, b) => a.name.localeCompare(b.name));

            const listHtml = sortedCountries.map(c => {
                return `<div class="location-tag">${getFlag(c.code)} ${c.name}</div>`;
            }).join('');

            const div = document.createElement('div');
            div.className = 'accordion-item';
            div.innerHTML = `
                <div class="accordion-header" onclick="toggleAccordion('cont-${i}')">
                    <span>${cont}</span>
                    <span class="accordion-header-sub">Visited ${sortedCountries.length} of ${continentTotals[cont]}</span>
                </div>
                <div id="cont-${i}" class="accordion-body">
                    ${sortedCountries.length ? listHtml : '<span style="opacity:0.6">No visits</span>'}
                </div>
            `;
            contStats.appendChild(div);
        });
    }

    window.toggleAccordion = (id) => { document.getElementById(id).classList.toggle('show'); }

    const homeCity = document.querySelector('#home-city');
    const cities = residenceCities(data.travels);
    for (const city of cities) {
        homeCity.add(new Option(city.city + ', ' + city.country_name, city.key));
    }
    restorePreferences();
    for (const select of document.querySelectorAll('.select-field select')) {
        const refresh = () => select.parentElement.querySelector('use')
            .setAttribute('href', 'src/icons.svg#' + select.value);
        select.addEventListener('change', refresh);
        refresh();
    }
    const map = createMap({ showTooltip, hideTooltip, countryClick, cityClick,
        getHome: () => cities[homeCity.selectedIndex].coordinates });

    initTimeline();

    createStory({
        map, setButton, getFlag, getCompanion,
        getEvents() {
            if (playInterval) togglePlay();
            closeSidebar();
            document.querySelector('#stats-overlay').classList.remove('visible');
            return state.events;
        },
        showEvent(events) {
            // Keep later stops in the same month out of the current scene.
            const travels = events.filter(e => !e.returning && !e.transit)
                .map(e => ({ ...e.location, visits: [{ date: e.date }] }));
            const visible = snapshot({ travels, flightData: [] }, events.at(-1).date.slice(0,7), 'all');
            map.update({ ...visible, events });
        },
        restore() { map.update(state); }
    });

    // Expose handlers referenced by inline onclick/oninput/onchange attributes in index.html
    window.toggleTheme = toggleTheme;
    window.togglePlay = togglePlay;
    window.handleSliderChange = handleSliderChange;
    window.toggleAviation = toggleAviation;
    window.changeCompanionFilter = handleSliderChange;
    window.toggleControls = toggleControls;
    window.updateProjection = map.reset;
    window.toggleStatsPanel = toggleStatsPanel;
    window.closeSidebar = closeSidebar;
}).catch(error => {
    console.error(error);
    document.querySelector('#map-error').hidden = false;
    document.querySelector('#current-date-label').textContent = 'Unavailable';
});

// Keep content scrolling independent of the sheet's dismissal gesture.
for (const header of document.querySelectorAll('.sidebar-header, .stats-header')) {
    let start;
    header.addEventListener('pointerdown', event => {
        if (event.target.closest('button') || !matchMedia('(max-width:760px), (max-height:540px)').matches) return;
        start = event.clientY;
        header.setPointerCapture(event.pointerId);
    });
    header.addEventListener('pointerup', event => {
        if (event.clientY - start > 55) header.parentElement.classList.remove('visible', 'open');
        start = undefined;
    });
    header.addEventListener('pointercancel', () => { start = undefined; });
}
