import CategoryPage from "./CategoryPage.jsx";

// "View all products" reuses the category page layout, configured for every product.
function AllProducts() {
  return <CategoryPage slug="all-products" />;
}

export default AllProducts;
