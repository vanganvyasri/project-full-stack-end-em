// server.js
const express = require('express');
const multer = require('multer'); // Multer is now properly required
const bodyParser = require('body-parser');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer'); 
const { v4: uuidv4 } = require('uuid'); 

const app = express();
const PORT = 3000;

// --- MULTER STORAGE CONFIGURATION ---
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        // Ensure the directory exists
        const uploadDir = path.join(__dirname, 'public/uploads');
        if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
        }
        cb(null, uploadDir); 
    },
    filename: (req, file, cb) => {
        // Creates a unique filename (e.g., product-16788888-1234.jpg)
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        const extension = path.extname(file.originalname);
        cb(null, file.fieldname + '-' + uniqueSuffix + extension);
    }
});
const upload = multer({ storage: storage });


// --- CONFIGURATION ---
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));
app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.json());

app.use(session({
    secret: 'a_very_secure_secret_key_for_sessions', // CHANGE THIS!
    resave: false,
    saveUninitialized: true,
    cookie: { maxAge: 1000 * 60 * 60 * 24 }
}));

// --- SIMULATED DATABASE (JSON) ---
const DB_FILE = 'database.json';

function initializeDB() {
    let db = { users: [], products: [], orders: [] };
    try {
        const data = fs.readFileSync(DB_FILE, 'utf8');
        db = JSON.parse(data);
        if (!db.users) db.users = [];
        if (!db.products) db.products = [];
        if (!db.orders) db.orders = [];
    } catch (error) {
        saveDB(db);
    }
    return db;
}

function getDB() {
    try {
        return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    } catch (error) {
        console.error("Error reading database.json. Re-initializing structure.");
        return initializeDB();
    }
}

function saveDB(db) {
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
}

initializeDB();


// --- EMAIL CONFIG (USE YOUR OWN CREDENTIALS) ---
const transporter = nodemailer.createTransport({
    service: 'gmail', 
    auth: {
        user: 'your_email@gmail.com', // Replace with your email
        pass: 'your_app_password'     // Replace with your App Password/Key
    }
});

// --- MIDDLEWARE & UTILITIES ---
function isAuthenticated(req, res, next) {
    if (req.session.userId) return next();
    res.redirect('/login?error=Please log in to view this page.');
}

function authenticateFarmer(req, res, next) {
    if (req.session.role === 'farmer') return next();
    res.redirect('/login?error=Access denied. Farmer account required.');
}

function getUsers() { return getDB().users; }
function saveUsers(users) { 
    const db = getDB();
    db.users = users;
    saveDB(db);
}


// --- BASE ROUTE ---
app.get('/', (req, res) => {
    if (req.session.role) {
        return res.redirect(`/${req.session.role}_dashboard`);
    }
    res.render('home', { session: req.session }); 
});


// --- AUTH ROUTES ---
app.get('/signup', (req, res) => {
    res.render('sign up', { error: null });
});

app.post('/signup', async (req, res) => {
    const { fullName, email, password, role, agreeTerms } = req.body; 
    const users = getUsers();

    if (!fullName || !email || !password || !role || agreeTerms !== 'on') {
        return res.render('sign up', { error: 'Please fill out all fields and agree to the terms.' });
    }
    if (users.some(user => user.email === email)) {
        return res.render('sign up', { error: 'An account with this email already exists.' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    
    const newUser = {
        id: Date.now(),
        fullName,
        email,
        password: hashedPassword,
        role,
        termsAgreed: true
    };

    users.push(newUser);
    saveUsers(users);

    res.redirect('/login?success=Account created successfully! Please log in.');
});

app.get('/login', (req, res) => {
    res.render('login', { 
        error: req.query.error || null,
        success: req.query.success || null
    });
});

app.post('/login', async (req, res) => {
    const { email, password, userRole } = req.body; 
    const users = getUsers();
    const user = users.find(u => u.email === email);

    if (!user || user.role !== userRole || !(await bcrypt.compare(password, user.password))) {
        return res.render('login', { 
            error: 'No user found with those details or incorrect credentials.', 
            success: null 
        });
    }

    req.session.userId = user.id;
    req.session.role = user.role;

    res.redirect(`/${user.role}_dashboard`);
});

app.get('/logout', (req, res) => {
    req.session.destroy(err => {
        if (err) console.error(err);
        res.redirect('/');
    });
});


// --- FARMER ROUTES: MANAGE LISTINGS ---
const categories = [
    { name: 'Dairy, Bread & Eggs', image: 'dairy_bread.png' }, // Placeholder images
    { name: 'Fruits & Vegetables', image: 'fruits_veg.png' },
    { name: 'Atta, Rice & Dal', image: 'atta_rice.png' },
    { name: 'Masala, Oil & More', image: 'masala_oil.png' }
];

app.get('/manage_listings', isAuthenticated, authenticateFarmer, (req, res) => {
    const db = getDB();
    const farmerProducts = db.products.filter(p => p.farmerId === req.session.userId); 

    res.render('manage_listings', { 
        categories: categories,
        products: farmerProducts,
        message: req.query.message || null,
        session: req.session 
    });
});

// **********************************************
// * MODIFIED /add_product ROUTE WITH MULTER *
// **********************************************
app.post('/add_product', isAuthenticated, authenticateFarmer, upload.single('product_image'), (req, res) => {
    const { name, category, price, stock } = req.body; // imageUrl is no longer needed from req.body
    
    // 1. Handle Image Path
    let imageUrl = '/images/default.png'; // Fallback default image
    if (req.file) {
        // Construct the public URL path
        imageUrl = '/uploads/' + req.file.filename; 
    }
    
    // 2. Input Validation
    if (!name || !price || !stock) {
        // If image is required, check if req.file is null and redirect with an error
        return res.redirect('/manage_listings?error=Missing product details (Name, Price, or Stock).');
    }

    const db = getDB();

    const newProduct = {
        id: uuidv4(),
        farmerId: req.session.userId,
        name,
        category,
        price: parseFloat(price),
        stock: parseInt(stock),
        imageUrl, // Use the path determined by Multer
        discount: 0
    };

    db.products.push(newProduct);
    saveDB(db);

    res.redirect('/manage_listings?message=Product added successfully!');
});


// --- CUSTOMER ROUTES: SHOP AND CART ---
app.get('/shop', (req, res) => {
    const db = getDB();
    
    res.render('shop', { 
        categories: categories,
        productsByCategory: db.products.reduce((acc, product) => {
            if (!acc[product.category]) acc[product.category] = [];
            if (product.stock > 0) acc[product.category].push(product);
            return acc;
        }, {}),
        isLoggedIn: !!req.session.userId,
        session: req.session 
    });
});

app.post('/add_to_cart', isAuthenticated, (req, res) => {
    // ... (Add to cart logic remains the same) ...
    const { productId, quantity } = req.body;
    const db = getDB();
    
    if (!req.session.cart) req.session.cart = [];

    const product = db.products.find(p => p.id === productId);
    const qty = parseInt(quantity);

    if (!product || product.stock < qty || qty <= 0) {
        return res.status(400).send('Product not available or invalid quantity.');
    }

    const itemIndex = req.session.cart.findIndex(item => item.productId === productId);

    if (itemIndex > -1) {
        req.session.cart[itemIndex].quantity += qty;
    } else {
        req.session.cart.push({
            productId: productId,
            name: product.name,
            price: product.price,
            quantity: qty
        });
    }

    res.redirect('/cart');
});

app.get('/cart', isAuthenticated, (req, res) => {
    res.render('cart', { cart: req.session.cart || [], session: req.session });
});

app.post('/checkout', isAuthenticated, async (req, res) => {
    const cart = req.session.cart;
    const { paymentMethod, address } = req.body;
    const db = getDB();
    const user = db.users.find(u => u.id === req.session.userId);

    // ... (Checkout logic and email sending remains the same) ...
    let orderTotal = 0;
    const orderId = uuidv4();

    cart.forEach(cartItem => {
        const product = db.products.find(p => p.id === cartItem.productId);
        if (product) product.stock -= cartItem.quantity;
        orderTotal += cartItem.price * cartItem.quantity;
    });

    db.orders.push({
        id: orderId,
        userId: user.id,
        items: cart,
        total: orderTotal,
        address: address,
        paymentMethod: paymentMethod,
        date: new Date()
    });

    saveDB(db); 
    req.session.cart = [];
    res.redirect('/customer_dashboard?message=Order placed successfully! Check your email for confirmation.');
});


// --- DASHBOARD AND BASIC NAV ROUTES ---
app.get('/farmer_dashboard', isAuthenticated, authenticateFarmer, (req, res) => {
    res.render('farmer_dashboard', { userRole: req.session.role, session: req.session });
});

app.get('/customer_dashboard', isAuthenticated, (req, res) => {
    if (req.session.role !== 'customer') return res.redirect('/login?error=Access denied.');
    res.render('customer_dashboard', { userRole: req.session.role, session: req.session });
});

app.get('/about', (req, res) => res.render('About', { session: req.session }));
app.get('/contact', (req, res) => res.render('Contact', { session: req.session }));
app.get('/orders', isAuthenticated, (req, res) => res.render('orders', { session: req.session }));
app.get('/profile', isAuthenticated, (req, res) => res.render('profile', { session: req.session }));


app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});