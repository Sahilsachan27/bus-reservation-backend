const path = require("path");
const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");

// Add this line to load variables from your .env file
require("dotenv").config({ path: path.join(__dirname, ".env") });

const app = express();
const PORT = process.env.PORT || 3000;
const MONGODB_URI = process.env.MONGODB_URI || "mongodb://localhost:27017/bus_reservation";

app.use(cors());
app.use(express.json());

// Update this line to point to the new frontend folder
app.use(express.static(path.join(__dirname, "../frontend")));

// --- Mongoose Models ---
const busSchema = new mongoose.Schema({
  name: String,
  operator: String,
  bus_type: String,
  total_seats: Number,
  rating: { type: Number, default: 4.5 },
  amenities: [String]
});
const Bus = mongoose.model("Bus", busSchema);

const tripSchema = new mongoose.Schema({
  bus_id: { type: mongoose.Schema.Types.ObjectId, ref: "Bus" },
  origin: String,
  destination: String,
  travel_date: String,
  departure_time: String,
  arrival_time: String,
  duration: String,
  fare: Number,
  boarding_point: String,
  dropping_point: String
});
const Trip = mongoose.model("Trip", tripSchema);

const bookingSchema = new mongoose.Schema({
  booking_ref: { type: String, unique: true },
  trip_id: { type: mongoose.Schema.Types.ObjectId, ref: "Trip" },
  passenger_name: String,
  passenger_email: String,
  passenger_phone: String,
  seats: [String],
  total_amount: Number,
  payment_method: String,
  status: { type: String, default: "confirmed" },
  booked_at: { type: Date, default: Date.now }
});
const Booking = mongoose.model("Booking", bookingSchema);

// --- Database Connection ---
mongoose.connect(MONGODB_URI).then(() => {
  console.log("Connected to MongoDB Atlas");
}).catch(err => {
  console.error("MongoDB connection error:", err);
});

// --- API Ends ---
app.get("/api/health", (_req, res) => res.json({ ok: true, database: "mongodb" }));

app.get("/api/locations", async (_req, res) => {
  const origins = await Trip.distinct("origin");
  const destinations = await Trip.distinct("destination");
  const locations = [...new Set([...origins, ...destinations])].sort();
  res.json(locations);
});

app.get("/api/trips", async (req, res) => {
  const { origin, destination, date } = req.query;
  const filter = {};
  
  if (origin) filter.origin = new RegExp(`^${origin}$`, "i");
  if (destination) filter.destination = new RegExp(`^${destination}$`, "i");
  if (date) filter.travel_date = date;

  const trips = await Trip.find(filter).populate("bus_id").sort({ travel_date: 1, departure_time: 1, fare: 1 });
  const result = await Promise.all(trips.map(async (trip) => {
    const bookings = await Booking.find({ trip_id: trip._id, status: "confirmed" });
    const bookedSeats = bookings.flatMap(b => b.seats);
    return {
      id: trip._id,
      bus_id: trip.bus_id._id,
      origin: trip.origin,
      destination: trip.destination,
      travel_date: trip.travel_date,
      departure_time: trip.departure_time,
      arrival_time: trip.arrival_time,
      duration: trip.duration,
      fare: trip.fare,
      name: trip.bus_id.name,
      operator: trip.bus_id.operator,
      bus_type: trip.bus_id.bus_type,
      total_seats: trip.bus_id.total_seats,
      rating: trip.bus_id.rating,
      amenities: trip.bus_id.amenities,
      available_seats: trip.bus_id.total_seats - bookedSeats.length
    };
  }));
  res.json(result);
});

app.get("/api/trips/:id/seats", async (req, res) => {
  const trip = await Trip.findById(req.params.id).populate("bus_id");
  if (!trip) return res.status(404).json({ error: "Trip not found" });

  const bookings = await Booking.find({ trip_id: trip._id, status: "confirmed" });
  const bookedSet = new Set(bookings.flatMap(b => b.seats));
  
  const seats = Array.from({ length: trip.bus_id.total_seats }, (_, index) => {
    const number = `S${String(index + 1).padStart(2, "0")}`;
    return { number, booked: bookedSet.has(number) };
  });

  res.json({ trip_id: trip._id, total_seats: trip.bus_id.total_seats, seats });
});

app.post("/api/bookings", async (req, res) => {
  const { trip_id, passenger_name, passenger_email, passenger_phone, seats, payment_method } = req.body;

  if (!trip_id || !passenger_name || !passenger_email || !passenger_phone || !Array.isArray(seats) || seats.length === 0) {
    return res.status(400).json({ error: "Passenger details and at least one seat are required" });
  }

  const trip = await Trip.findById(trip_id).populate("bus_id");
  if (!trip) return res.status(404).json({ error: "Trip not found" });
  if (seats.length > 6) return res.status(400).json({ error: "You can book up to 6 seats at once" });

  const currentBookings = await Booking.find({ trip_id: trip._id, status: "confirmed" });
  const bookedSet = new Set(currentBookings.flatMap(b => b.seats));
  
  const invalidSeat = seats.find((seat) => !/^S\d{2}$/.test(seat) || Number(seat.slice(1)) > trip.bus_id.total_seats);
  if (invalidSeat) return res.status(400).json({ error: `Invalid seat ${invalidSeat}` });

  const unavailable = seats.filter((seat) => bookedSet.has(seat));
  if (unavailable.length) {
    return res.status(409).json({ error: `Seat already booked: ${unavailable.join(", ")}` });
  }

  const booking_ref = `BRS-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const total_amount = trip.fare * seats.length;

  const newBooking = new Booking({
    booking_ref, trip_id, passenger_name, passenger_email, passenger_phone,
    seats, total_amount, payment_method: payment_method || "UPI"
  });

  await newBooking.save();

  res.status(201).json({
    id: newBooking._id, booking_ref, status: "confirmed", total_amount, seats, trip
  });
});

app.get("/api/bookings/:reference", async (req, res) => {
  const booking = await Booking.findOne({ booking_ref: req.params.reference }).populate({
    path: "trip_id",
    populate: { path: "bus_id" }
  });

  if (!booking) return res.status(404).json({ error: "Booking not found" });
  
  res.json({
    booking_ref: booking.booking_ref,
    status: booking.status,
    passenger_name: booking.passenger_name,
    passenger_email: booking.passenger_email,
    passenger_phone: booking.passenger_phone,
    seats: booking.seats,
    total_amount: booking.total_amount,
    origin: booking.trip_id.origin,
    destination: booking.trip_id.destination,
    travel_date: booking.trip_id.travel_date,
    departure_time: booking.trip_id.departure_time,
    arrival_time: booking.trip_id.arrival_time,
    name: booking.trip_id.bus_id.name,
    operator: booking.trip_id.bus_id.operator,
    bus_type: booking.trip_id.bus_id.bus_type
  });
});

app.get("/api/admin/stats", async (_req, res) => {
  const [trips, buses, bookings, revenueData, recent] = await Promise.all([
    Trip.countDocuments(),
    Bus.countDocuments(),
    Booking.countDocuments({ status: "confirmed" }),
    Booking.aggregate([
      { $match: { status: "confirmed" } },
      { $group: { _id: null, total: { $sum: "$total_amount" } } }
    ]),
    Booking.find().sort({ booked_at: -1 }).limit(6).select("booking_ref passenger_name total_amount booked_at")
  ]);

  res.json({
    stats: {
      trips, buses, bookings,
      revenue: revenueData.length ? revenueData[0].total : 0
    },
    recent
  });
});

app.get("/", (req, res) => {
  res.send("Bus Reservation API is running!");
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "../frontend", "index.html"));
});

app.listen(PORT, () => {
  console.log(`Bus reservation system running on http://localhost:${PORT}`);
});
