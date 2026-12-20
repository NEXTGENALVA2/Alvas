/** Countries a shop can be set up in, with the currency it sells in. Any other country works too: pick "Other" and USD is used. */
export const COUNTRIES = [
  ["BD", "Bangladesh", "BDT"],
  ["IN", "India", "INR"],
  ["PK", "Pakistan", "PKR"],
  ["NP", "Nepal", "NPR"],
  ["LK", "Sri Lanka", "LKR"],
  ["AE", "United Arab Emirates", "AED"],
  ["SA", "Saudi Arabia", "SAR"],
  ["MY", "Malaysia", "MYR"],
  ["SG", "Singapore", "SGD"],
  ["ID", "Indonesia", "IDR"],
  ["PH", "Philippines", "PHP"],
  ["TH", "Thailand", "THB"],
  ["VN", "Vietnam", "VND"],
  ["GB", "United Kingdom", "GBP"],
  ["US", "United States", "USD"],
  ["CA", "Canada", "CAD"],
  ["AU", "Australia", "AUD"],
  ["DE", "Germany", "EUR"],
  ["FR", "France", "EUR"],
  ["IT", "Italy", "EUR"],
  ["ES", "Spain", "EUR"],
  ["NL", "Netherlands", "EUR"],
  ["IE", "Ireland", "EUR"],
  ["TR", "Türkiye", "TRY"],
  ["NG", "Nigeria", "NGN"],
  ["KE", "Kenya", "KES"],
  ["ZA", "South Africa", "ZAR"],
  ["BR", "Brazil", "BRL"],
] as const;

export const COUNTRY_OPTIONS = COUNTRIES.map(([code, name]) => [code, name] as const);
export const currencyOf = (country: string) => COUNTRIES.find(([code]) => code === country)?.[2] ?? "USD";
export const countryName = (code: string) => COUNTRIES.find(([c]) => c === code)?.[1] ?? code;
