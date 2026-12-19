// An emoji for a dish with no photo yet, picked from its name ("Golden Eagle
// Latte" -> ☕) or, when the name doesn't say, its tags. Shown in lists
// (top dishes, the menu, feed cards) so dishes without photos still look
// finished. Never used as a dish's photo on its own page.

// First match wins, so specific words come before general ones
// ("chicken sandwich" is a sandwich, "milkshake" isn't milk).
const BY_NAME: [RegExp, string][] = [
  [/coffee (crumb )?cake|banana bread|cake pop/, '🧁'],
  [/milkshake|\bshakes?\b|frosted|freeze|frappe|blizzard|float/, '🥤'],
  [/smoothie|boba|lemonade|soda|\bcoke\b|cola|dr pepper|sprite|refresher|rebel|\bmyst\b|\bfizz\b|h2o|slush|juice|punch|sunjoy/, '🥤'],
  [/latte|mocha|espresso|coffee|cold brew|americano|cappuccino|macchiato|breve|chai|cocoa/, '☕'],
  [/\btea\b|matcha/, '🍵'],
  [/beer|\bipa\b|lager|\bale\b|stout/, '🍺'],
  [/\bwine\b|sangria|prosecco|champagne/, '🍷'],
  [/margarita|cocktail|martini|mojito|mimosa|spritz|old fashioned/, '🍸'],
  [/ice ?cream|icedream|gelato|sundae|soft serve|cone|frozen yogurt|froyo/, '🍦'],
  [/donut|doughnut/, '🍩'],
  [/cookie/, '🍪'],
  [/cake|cupcake|cheesecake|cake pop|brownie|muffin/, '🧁'],
  [/\bpie\b|cobbler|churro|dessert|pastry|croissant/, '🥐'],
  [/\bfries\b|\bfry\b|tots|hash brown|potato/, '🍟'],
  [/pancake|waffle|french toast/, '🥞'],
  [/pizza|\bslice\b|calzone|stromboli/, '🍕'],
  [/burger|smash|big mac|whopper|quarter pounder|\bmcdouble\b|cheeseburger/, '🍔'],
  [/hot dog|corn dog|bratwurst/, '🌭'],
  [/burrito|wrap/, '🌯'],
  [/taco|quesadilla|nacho|enchilada|tostada|fajita/, '🌮'],
  [/sushi|sashimi|nigiri|\bpoke\b|california roll|tuna roll|dragon roll/, '🍣'],
  [/ramen|pho|noodle|udon|lo mein|chow mein|pad thai/, '🍜'],
  [/pasta|spaghetti|fettuccine|alfredo|lasagna|penne|ravioli|mac (and|&) cheese|mac n/, '🍝'],
  [/sandwich|sub\b|hoagie|panini|club|melt|biscuit|grill\b|blt/, '🥪'],
  [/salad|kale|greens/, '🥗'],
  [/soup|chili|stew|chowder|bisque/, '🍲'],
  [/wings?\b|nugget|tender|strips|chicken/, '🍗'],
  [/steak|brisket|rib|beef|barbacoa|carnitas|pork/, '🥩'],
  [/shrimp|fish|salmon|tuna|crab|lobster|oyster|seafood/, '🍤'],
  [/egg|omelet|breakfast/, '🍳'],
  [/rice|bowl/, '🍚'],
  [/bread|bagel|toast|knot|pretzel/, '🥖'],
  [/sauce|dip|salsa|guac|queso|dressing/, '🥣'],
  [/water/, '💧'],
];

// Each food tag's emoji first, then the name-based emoji that also fit it
// ("Milkshake" tagged dessert keeps 🥤; "Basil Chicken Ricotta" tagged pizza
// becomes 🍕). Most specific tags first.
const BY_TAG: [string, string[]][] = [
  ['pizza', ['🍕']],
  ['burger', ['🍔']],
  ['sushi', ['🍣']],
  ['noodles', ['🍜']],
  ['pasta', ['🍝']],
  ['wings', ['🍗']],
  ['salad', ['🥗']],
  ['soup', ['🍲']],
  ['sandwich', ['🥪', '🌭', '🌯']],
  ['coffee-tea', ['☕', '🍵']],
  ['alcoholic-drink', ['🍸', '🍺', '🍷']],
  ['mexican', ['🌮', '🌯', '🍚', '🥣', '🥩', '🍗', '🍤']],
  ['steak', ['🥩']],
  ['bbq', ['🥩', '🍗', '🥪', '🌭']],
  ['seafood', ['🍤', '🍣']],
  ['dessert', ['🧁', '🍦', '🍩', '🍪', '🥐', '🥤', '🥞']],
  ['drink', ['🥤', '☕', '🍵', '💧', '🍺', '🍷', '🍸']],
  ['breakfast', ['🍳', '🥞', '🥐', '🥖', '🥪', '🌯', '🍩', '🧁', '☕']],
  ['chicken', ['🍗', '🥪', '🌯', '🥗', '🌮', '🍚']],
  ['side', ['🍟', '🥗', '🥖', '🥣', '🍚', '🍲']],
  ['appetizer', ['🥟', '🍟', '🍗', '🥖', '🥣', '🌮', '🍤']],
];

// Emoji from the name, unless the dish's tags say it's something else: then
// the first matching tag's emoji wins.
export function dishIcon(name: string, tags: readonly string[] = []) {
  const lower = name.toLowerCase();
  const fromName = BY_NAME.find(([pattern]) => pattern.test(lower))?.[1];
  const tagged = BY_TAG.filter(([tag]) => tags.includes(tag));

  if (tagged.length === 0) return fromName ?? '🍽️';

  if (fromName && tagged.some(([, icons]) => icons.includes(fromName))) {
    return fromName;
  }

  return tagged[0][1][0];
}
