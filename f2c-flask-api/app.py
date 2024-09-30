from flask import Flask, request, jsonify
import json
from datetime import datetime
from flask_cors import CORS

# Initialize the Flask application
app = Flask(__name__)
# Enable CORS for all domains, on all routes, for all methods
CORS(app) 

def filter_farmer_orders(db_data, farmer_id):
    """Filters all orders to include only items belonging to the given farmer_id."""
    
    # Pre-process products for quick lookup: {productId: product_object}
    products = {p['id']: p for p in db_data.get('products', [])}
    all_orders = db_data.get('orders', [])
    
    # Ensure farmer_id is treated as a string for consistent comparison with Node's IDs
    farmer_id_str = str(farmer_id) 

    farmer_orders = []

    for order in all_orders:
        farmer_items = []
        for item in order['items']:
            product = products.get(item['productId'])
            
            # Check 1: Does the product exist?
            # Check 2: Does the product belong to the logged-in farmer?
            # Note: We convert product.get('farmerId') to string for safe comparison 
            # with the string ID passed from Node.js/JSON.
            if product and str(product.get('farmerId')) == farmer_id_str:
                farmer_items.append(item)

        if farmer_items:
            # Recalculate total just for the farmer's items in this order
            farmer_order_total = sum(item['lineTotal'] for item in farmer_items)
            
            # Build the order object for this farmer
            farmer_orders.append({
                'orderId': order['orderId'],
                'date': order['date'],
                'address': order['address'],
                'paymentMethod': order['paymentMethod'],
                'status': order['status'],
                'items': farmer_items,
                'total': farmer_order_total
            })

    # Sort by date (newest first)
    # The .replace('Z', '+00:00') handles the 'Z' suffix in ISO date strings 
    # to be compatible with Python's datetime.fromisoformat()
    farmer_orders.sort(key=lambda x: datetime.fromisoformat(x['date'].replace('Z', '+00:00')), reverse=True)
    return farmer_orders

# Define the API endpoint that Node.js will call
@app.route('/api/farmer/orders', methods=['POST'])
def get_farmer_orders():
    
    # === UPDATED: Add a check for JSON Content-Type ===
    if not request.is_json:
        # Returns a 415 error if the request body is not JSON
        return jsonify({"error": "Unsupported Media Type. Expected 'application/json' in Content-Type header."}), 415

    # Expects JSON data containing 'db' (full database) and 'farmerId'
    try:
        data = request.json
    except Exception as e:
        # This can catch issues if the JSON is malformed
        return jsonify({"error": f"Invalid JSON body: {e}"}), 400
    
    db_data = data.get('db')
    farmer_id = data.get('farmerId')
    
    if not db_data or farmer_id is None: # Use 'is None' to correctly check for missing ID
        return jsonify({"error": "Missing 'db' data or 'farmerId' in the request body"}), 400

    # Call the Python filtering logic
    try:
        filtered_orders = filter_farmer_orders(db_data, farmer_id)
        
        # Return the filtered data back to Node.js
        return jsonify(filtered_orders), 200

    except Exception as e:
        # Catch any unexpected errors during processing (e.g., data format issues)
        print(f"Internal processing error: {e}")
        return jsonify({"error": f"An unexpected error occurred during order processing: {e}"}), 500

if __name__ == '__main__':
    # Run the Flask server on port 5000
    print("Flask API running on http://127.0.0.1:5000")
    # Set host='0.0.0.0' to ensure it's externally accessible (even on local network/docker), 
    # but '127.0.0.1' is fine for a standard localhost setup
    app.run(host='0.0.0.0', port=5001, debug=True)