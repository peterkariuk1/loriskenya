import { useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import Header from "../components/Header.jsx";
import Footer from "../components/Footer.jsx";
import CategoryPage from "./CategoryPage.jsx";
import { useOffersLoaded, useStorefrontOffers } from "../data/offerStore.js";
import { describeOffer, isOfferActive, offerCoversProduct } from "../offers/offerModel.js";
import Seo from "../seo/Seo.jsx";
import { NOINDEX } from "../seo/seoData.js";
import "../styles/category.css";

// /offers/<id>: the category page layout listing the offer's products.
const OfferPage = () => {
  const { offerId } = useParams();
  const offers = useStorefrontOffers();
  const loaded = useOffersLoaded();
  const offer = offers.find((item) => item.id === offerId);
  const live = offer && isOfferActive(offer);

  const config = useMemo(() => (offer ? {
    slug: `offers/${offer.id}`,
    label: offer.name,
    title: offer.name,
    subtitle: describeOffer(offer),
    match: (product) => offerCoversProduct(offer, product),
  } : null), [offer]);

  if (live && config) return <CategoryPage key={offer.id} slug={config.slug} config={config} />;

  return (
    <>
      <Seo title={loaded ? "Offer ended | Loris Kenya" : "Special offer | Loris Kenya"} robots={NOINDEX} />
      <Header />
      <section className="category-hero">
        <h1>{loaded ? "This offer has ended" : "Loading offer…"}</h1>
      </section>
      <main className="category-page">
        {loaded && (
          <p className="category-empty">
            <Link to="/">Back to the shop</Link>
          </p>
        )}
      </main>
      <Footer />
    </>
  );
};

export default OfferPage;
