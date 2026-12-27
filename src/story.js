import { kilometres, formatKm } from './routes.js';

export function createStory({ map, getEvents, showEvent, restore, setButton, getFlag, getCompanion }) {
    const el = name => document.querySelector('#story-' + name);
    const panel = document.querySelector('#story');
    const seek = el('seek');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let events, index, elapsed, previous, frame, playing, done, duration;
    const travelTime = 1750;
    function play(value) {
        playing = value;
        cancelAnimationFrame(frame);
        setButton(el('play'), value ? 'pause' : 'play', value ? 'Pause story' : 'Play story');
        if (value) {
            previous = performance.now();
            frame = requestAnimationFrame(tick);
        }
    }
    function move() {
        const t = reduced.matches ? 1 : Math.min(1,elapsed / travelTime);
        map.storyFrame(events[index],d3.easeCubicInOut(t));
    }
    function select(i, skipMotion = false) {
        index = i;
        done = false;
        const event = events[i];
        const city = event.location;
        elapsed = skipMotion || !event.from || reduced.matches ? travelTime : 0;
        const dwell = event.transit ? 700 : event.returning ? 1200 : city.type === 'residence' ? 3000 : 2200;
        duration = travelTime + dwell;
        seek.value = i;
        el('prev').disabled = i === 0;
        el('next').disabled = i === events.length-1;
        seek.setAttribute('aria-valuetext', event.transit ? 'Transit via ' + event.city : event.city + ', ' + event.date);
        el('count').textContent = `${i+1} / ${events.length}`;
        const date = new Date(event.date + 'T00:00:00').toLocaleDateString('en-GB',
            {day:'numeric',month:'short',year:'numeric'});
        el('date').textContent = event.transit ? 'Transit · Onward to ' + event.onward
            : event.returning ? 'Return to base · ≈ ' + date
            : (event.approximate ? '≈ ' : '') + (city.custom_date_label || date);
        el('place').textContent = `${getFlag(city.country_code)} ${city.city}, ${city.country_name}`;
        const label = event.transit ? 'Connection' : event.returning ? 'Home' : city.badge_label || {trip:'Visit',residence:'Residence',layover:'Layover'}[city.type];
        const leg = event.from ? ` · ${formatKm(kilometres(event))} straight-line from ${event.fromCity}` : '';
        el('details').textContent = label + ' · ' + getCompanion(event.companion || city.companion).label + leg;
        showEvent(events.slice(0,i+1));
        move();
    }
    function tick(now) {
        const moving = elapsed < travelTime;
        elapsed += Math.min(100,now-previous) * Number(el('speed').value);
        previous = now;
        if (moving) move();
        if (elapsed >= duration) {
            if (index === events.length-1) {
                done = true;
                play(false);
                return;
            }
            select(index+1);
        }
        frame = requestAnimationFrame(tick);
    }
    el('start').onclick = () => {
        events = getEvents();
        if (!events.length) return;
        panel.hidden = false;
        document.body.classList.add('telling');
        seek.max = events.length-1;
        map.beginStory();
        select(0);
        play(true);
        el('play').focus();
    };
    function exit() {
        play(false);
        panel.hidden = true;
        document.body.classList.remove('telling');
        map.endStory();
        restore();
        el('start').focus();
    }
    el('exit').onclick = exit;
    el('play').onclick = () => {
        if (done) select(0);
        play(!playing);
    };
    el('prev').onclick = () => select(index-1,!playing);
    el('next').onclick = () => select(index+1,!playing);
    seek.oninput = () => select(Number(seek.value),true);
    document.addEventListener('keydown', e => {
        if (panel.hidden) return;
        if (e.key === 'Escape') exit();
        else if (e.target !== seek && e.target !== el('speed')) {
            if (e.key === 'ArrowLeft') el('prev').click();
            if (e.key === 'ArrowRight') el('next').click();
        }
    });
    document.addEventListener('visibilitychange', () => {
        if (!panel.hidden && document.hidden) play(false);
    });
}
