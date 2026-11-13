import { Link, useLocation, useNavigationType } from "react-router-dom";
import { Helmet } from "react-helmet";
import Header from "../components/Header.jsx";
import Footer from "../components/Footer.jsx";
import SpecialOffersGrid from "../components/SpecialOffersGrid.jsx";
import { useStorefrontScrollRestoration } from "../hooks/useStorefrontScrollRestoration.js";
import "../styles/grid.css";
import "../styles/category.css";

// /offers: every active offer, in the category page layout.
const OffersPage = () => {
  const location = useLocation();
  const navigationType = useNavigationType();
  useStorefrontScrollRestoration(location, navigationType);

  return (
    <>
      <Helmet>
        <title>Loris | Special Offers</title>
        <meta name="description" content="Current offers, bundles and free gifts at Loris Kenya." />
        <link rel="canonical" href="https://www.loriskenya.com/offers" />
      </Helmet>
      <Header />
      <section className="category-hero">
        <h1>Special Offers</h1>
      </section>
      <main id="grid-section" className="category-page">
        <nav className="category-breadcrumb" aria-label="Breadcrumb">
          <ol>
            <li><Link to="/">Home</Link></li>
            <li aria-current="page">Offers</li>
          </ol>
        </nav>
        <SpecialOffersGrid variant="page" emptyMessage="No offers running right now. Check back soon." />
      </main>
      <Footer />
    </>
  );
};

export default OffersPage;
