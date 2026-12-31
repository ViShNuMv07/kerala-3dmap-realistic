[out:json][timeout:120][bbox:25.1785,55.2370,25.2380,55.3030];
(
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|service|living_street|pedestrian|footway|path|steps|cycleway|track|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"];
  way["leisure"~"^(park|garden|pitch|playground|golf_course|nature_reserve|stadium|sports_centre|swimming_pool|marina)$"];
  way["amenity"="parking"];
  way["landuse"];
  way["natural"~"^(water|wood|scrub|grassland|tree_row|wetland|beach|sand|bare_rock)$"];
  relation["leisure"="park"];
  relation["natural"~"^(water|wetland|beach|sand)$"];
  node["natural"="tree"];
);
out geom qt;
