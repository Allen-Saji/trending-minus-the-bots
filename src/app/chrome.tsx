import { Brand } from "./brand";
import { Navigation, ThemeSwitch } from "./controls";

export function SiteHeader() {
  return (
    <header>
      <div className="wrap topbar">
        <Brand/>
        <Navigation/>
        <div className="tools"><ThemeSwitch/></div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer>
      <div className="wrap">
        <Brand/>
        <a href="https://www.coingecko.com/en/api">Data provided by CoinGecko</a>
        <p>Patterns in public data, not proof of intent. Not financial advice.</p>
      </div>
    </footer>
  );
}
