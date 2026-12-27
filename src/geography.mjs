// Natural Earth uses numeric ISO codes. Northern Cyprus has no numeric ID.
const codes = {
    250:'FRA', 792:'TUR', 470:'MLT', 156:'CHN', 344:'HKG', 446:'MAC', 634:'QAT',
    32:'ARG', 688:'SRB', 840:'USA', 690:'SYC', 756:'CHE', 380:'ITA', 400:'JOR',
    818:'EGY', 784:'ARE', 480:'MUS', 462:'MDV', 504:'MAR', 724:'ESP', 826:'GBR',
    492:'MCO', 372:'IRL', 643:'RUS', 528:'NLD', 300:'GRC', 276:'DEU', 56:'BEL',
    196:'CYP', 275:'PSE', 376:'ISR', 48:'BHR', 203:'CZE', 246:'FIN', 578:'NOR',
    208:'DNK', 440:'LTU', 804:'UKR', 410:'KOR', 268:'GEO'
};
export function decodeWorld(world, topojson, geoArea) {
    const features = topojson.feature(world, world.objects.countries).features;
    for (const f of features) {
        // Quantization flips a few tiny islands at 10m. D3 would fill the
        // complement of each reversed ring, covering the whole globe.
        if (f.geometry.type === 'MultiPolygon') {
            for (const coordinates of f.geometry.coordinates) {
                if (geoArea({ type: 'Polygon', coordinates }) > 2 * Math.PI) {
                    for (const ring of coordinates) ring.reverse();
                }
            }
        }
        f.code = f.properties.name === 'N. Cyprus' ? 'NCY' : codes[+f.id];
    }
    // Keep French Guiana separate from visits to metropolitan France.
    const france = features.find(f => f.code === 'FRA');
    const polygons = france.geometry.coordinates;
    const guiana = p => p[0][0][0] < -50 && p[0][0][1] < 10 && p[0][0][1] > 0;
    france.geometry.coordinates = polygons.filter(p => !guiana(p));
    features.push({ properties: { name: 'French Guiana' }, type: 'Feature',
        geometry: { type: 'MultiPolygon', coordinates: polygons.filter(guiana) } });
    return features;
}
