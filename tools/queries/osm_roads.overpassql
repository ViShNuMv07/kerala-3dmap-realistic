[out:json][timeout:90][bbox:11.7256,75.4661,11.7794,75.5184];
(
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|service|living_street|pedestrian|footway|path|steps|cycleway|track|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"];
  way["leisure"~"^(park|garden|pitch|playground|golf_course|nature_reserve|stadium|sports_centre)$"];
  way["landuse"];
  way["natural"~"^(water|wood|scrub|grassland|tree_row|wetland|beach|sand|bare_rock)$"];
  relation["leisure"="park"];
  relation["natural"~"^(water|wetland)$"];
  node["natural"="tree"];
);
out tags geom qt;
