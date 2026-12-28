[out:json][timeout:90][bbox:25.4268,81.8124,25.4704,81.8610];
(
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|service|living_street|pedestrian|footway|path|steps|cycleway|track|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"];
  way["leisure"~"^(park|garden|pitch|playground|golf_course|nature_reserve|stadium|sports_centre)$"];
  way["landuse"];
  way["natural"~"^(water|wood|scrub|grassland|tree_row)$"];
  relation["leisure"="park"];
  relation["natural"="water"];
  node["natural"="tree"];
);
out tags geom qt;
