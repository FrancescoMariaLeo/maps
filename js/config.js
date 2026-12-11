/* Global config: every data source is OpenStreetMap (or OSM-derived) and free/open. */
window.GM = window.GM || {};

GM.config = {
  center: [48.8566, 2.3522],
  zoom: 15,

  endpoints: {
    nominatim: "https://nominatim.openstreetmap.org",
    osrm: "https://router.project-osrm.org",
    overpass: "https://overpass-api.de/api/interpreter",
    overpassMirror: "https://overpass.kumi.systems/api/interpreter"
  },

  profiles: { car: "driving", bike: "cycling", foot: "walking" },

  /* Nominatim asks heavy users to identify themselves. Set your contact address
     before putting this app in front of real traffic. */
  contact: "",

  baseLayers: [
    {
      id: "standard",
      name: "Standard",
      url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
      thumb: "https://tile.openstreetmap.org/12/2074/1409.png"
    },
    {
      id: "humanitarian",
      name: "Humanitarian",
      url: "https://a.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, tiles: HOT',
      maxZoom: 19,
      thumb: "https://a.tile.openstreetmap.fr/hot/12/2074/1409.png"
    },
    {
      id: "cycle",
      name: "Cycling",
      url: "https://a.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, CyclOSM',
      maxZoom: 19,
      thumb: "https://a.tile-cyclosm.openstreetmap.fr/cyclosm/12/2074/1409.png"
    },
    {
      id: "topo",
      name: "Terrain",
      url: "https://a.tile.opentopomap.org/{z}/{x}/{y}.png",
      attribution: 'Map data &copy; OpenStreetMap contributors, SRTM | Style &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
      maxZoom: 17,
      thumb: "https://a.tile.opentopomap.org/12/2074/1409.png"
    },
    {
      id: "night",
      name: "Night",
      url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
      night: true,
      thumb: "https://tile.openstreetmap.org/12/2074/1409.png"
    }
  ],

  categories: [
    { id: "restaurant", label: "Restaurants", icon: "food", q: '["amenity"="restaurant"]' },
    { id: "cafe", label: "Cafes", icon: "cafe", q: '["amenity"="cafe"]' },
    { id: "bar", label: "Bars", icon: "bar", q: '["amenity"~"^(bar|pub)$"]' },
    { id: "hotel", label: "Hotels", icon: "bed", q: '["tourism"~"^(hotel|guest_house|hostel)$"]' },
    { id: "grocery", label: "Groceries", icon: "cart", q: '["shop"~"^(supermarket|convenience|greengrocer|bakery)$"]' },
    { id: "fuel", label: "Petrol", icon: "fuel", q: '["amenity"="fuel"]' },
    { id: "charging", label: "EV charging", icon: "plug", q: '["amenity"="charging_station"]' },
    { id: "pharmacy", label: "Pharmacies", icon: "cross", q: '["amenity"="pharmacy"]' },
    { id: "atm", label: "ATMs", icon: "bank", q: '["amenity"~"^(atm|bank)$"]' },
    { id: "parking", label: "Parking", icon: "parking", q: '["amenity"="parking"]' },
    { id: "attraction", label: "Attractions", icon: "star", q: '["tourism"~"^(attraction|museum|viewpoint|artwork)$"]' },
    { id: "park", label: "Parks", icon: "tree", q: '["leisure"~"^(park|garden)$"]' }
  ],

  storage: { saved: "openmaps.saved", recents: "openmaps.recents", layer: "openmaps.layer" }
};
