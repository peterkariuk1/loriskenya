import { Link, useLocation, useNavigationType } from "react-router-dom";
import Header from "../components/Header.jsx";
import Banner from "../components/Banner.jsx";
import Categories from "../components/Categories.jsx";
import OfferBanner from "../components/OfferBanner.jsx";
import SpecialOffersGrid from "../components/SpecialOffersGrid.jsx";
import MensGrid from "../components/MensGrid.jsx";
import BestSellerGrid from "../components/BestSellerGrid.jsx";
import LadiesGrid from "../components/LadiesGrid.jsx";
import Footer from "../components/Footer.jsx";
import Seo from "../seo/Seo.jsx";
import { HOME_SEO, organizationJsonLd } from "../seo/seoData.js";
import { useStorefrontScrollRestoration } from "../hooks/useStorefrontScrollRestoration";
import { getSectionOrder } from "../utils/personalizationRanking.js";

const Home = () => {
  const location = useLocation();
  const navigationType = useNavigationType();
  useStorefrontScrollRestoration(location, navigationType);

  return (
    <>
      <Seo
        title={HOME_SEO.title}
        description={HOME_SEO.description}
        path="/"
        jsonLd={[organizationJsonLd()]}
      />
      <div className="home-page">
        <Header />
        <OfferBanner />
        <Banner />
        <Categories />
        <SpecialOffersGrid />
        {getSectionOrder().map((section) => {
          if (section === "bestSellers") return <BestSellerGrid key={section} />;
          if (section === "ladies") return <LadiesGrid key={section} />;
          return <MensGrid key={section} />;
        })}

        <Link to="/all-products">
          <button
            type="button"
            style={{ textDecoration: "none" }}
            className="view-all-button"
          >
            View All Products
          </button>
        </Link>

        <Footer />
      </div>
    </>
  );
};

export default Home;
