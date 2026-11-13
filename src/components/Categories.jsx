import "../styles/filters.css";
import { Link } from "react-router-dom";
import diffuserImage from "../assets/lorisdiffusers.jpg";
import bodyCareImage from "../assets/lorisbodycare.webp";
import cologneImage from "../assets/loriscologne.jpg";
import ladiesImage from "../assets/womanperfume.jpeg";
import menImage from "../assets/manperfume.jpeg";
import EditorialHeading from "./EditorialHeading";
import { STOREFRONT_CATEGORIES } from "../utils/storefrontCategories.js";

const tileImages = {
    "women-perfumes": ladiesImage,
    "men-perfumes": menImage,
    "house-fragrances": diffuserImage,
    colognes: cologneImage,
    "body-care": bodyCareImage,
};

function Categories() {
    return (
        <div className="filters-section">
            <div className="category-section">
                {/* The home page's single H1; .section-title fixes its size, weight and margins. */}
                <EditorialHeading as="h1" className="section-title">
                    Browse Categories
                </EditorialHeading>
                <div className="slider-wrapper">
                    <div className="category-slider">
                        {STOREFRONT_CATEGORIES.map((cat) => (
                            <Link className="category-card" key={cat.slug} to={`/${cat.slug}`}>
                                <img src={tileImages[cat.slug]} alt="" className="category-img" />
                                <p className="category-text">{cat.label}</p>
                            </Link>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
}

export default Categories;
