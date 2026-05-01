const mongoose = require("mongoose");
const fs = require("fs");
const path = require("path");

// Load environment variables from the .env file
require("dotenv").config({ path: path.join(__dirname, ".env") });

const MONGODB_URI = process.env.MONGODB_URI || "mongodb://localhost:27017/bus_reservation";

// --- Mongoose Models ---
const busSchema = new mongoose.Schema({
  name: String, 
  operator: String, 
  bus_type: String,
  total_seats: Number, 
  rating: Number, 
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
  booking_ref: String, 
  trip_id: { type: mongoose.Schema.Types.ObjectId, ref: "Trip" },
  passenger_name: String, 
  passenger_email: String, 
  passenger_phone: String,
  seats: [String], 
  total_amount: Number, 
  payment_method: String,
  status: String, 
  booked_at: Date
});
const Booking = mongoose.model("Booking", bookingSchema);

async function seedDB() {
  try {
    await mongoose.connect(MONGODB_URI);
    console.log("Connected to MongoDB Atlas...");

    // Clear existing data to avoid duplicates
    await Bus.deleteMany({});
    await Trip.deleteMany({});
    await Booking.deleteMany({});
    console.log("Cleared existing collections...");

    // Read the JSON file
    const dataPath = path.join(__dirname, "bus_reservation.json");
    let fileContent = fs.readFileSync(dataPath, "utf-8");
    
    // Remove hidden BOM character if it exists
    fileContent = fileContent.replace(/^\uFEFF/, '');
    
    const jsonData = JSON.parse(fileContent);

    const busIdMap = {};
    const tripIdMap = {};

    // 1. Insert Buses
    for (const busData of jsonData.buses) {
      const bus = new Bus({
        name: busData.name, 
        operator: busData.operator,
        bus_type: busData.bus_type, 
        total_seats: busData.total_seats,
        rating: busData.rating, 
        amenities: busData.amenities
      });
      await bus.save();
      busIdMap[busData.id] = bus._id; // Map JSON integer ID to MongoDB ObjectId
    }
    console.log(`Inserted ${jsonData.buses.length} Buses.`);

    // 2. Insert Trips
    for (const tripData of jsonData.trips) {
      const trip = new Trip({
        bus_id: busIdMap[tripData.bus_id],
        origin: tripData.origin, 
        destination: tripData.destination,
        travel_date: tripData.travel_date, 
        departure_time: tripData.departure_time,
        arrival_time: tripData.arrival_time, 
        duration: tripData.duration,
        fare: tripData.fare, 
        boarding_point: tripData.boarding_point, 
        dropping_point: tripData.dropping_point
      });
      await trip.save();
      tripIdMap[tripData.id] = trip._id; // Map JSON integer ID to MongoDB ObjectId
    }
    console.log(`Inserted ${jsonData.trips.length} Trips.`);

    // 3. Insert Bookings
    for (const bookingData of jsonData.bookings) {
      const booking = new Booking({
        booking_ref: bookingData.booking_ref,
        trip_id: tripIdMap[bookingData.trip_id],
        passenger_name: bookingData.passenger_name, 
        passenger_email: bookingData.passenger_email,
        passenger_phone: bookingData.passenger_phone, 
        seats: bookingData.seats,
        total_amount: bookingData.total_amount, 
        payment_method: bookingData.payment_method,
        status: bookingData.status, 
        booked_at: new Date(bookingData.booked_at)
      });
      await booking.save();
    }
    console.log(`Inserted ${jsonData.bookings.length} Bookings.`);

    console.log("Database seeded successfully!");
    process.exit(0);
  } catch (error) {
    console.error("Error seeding DB:", error);
    process.exit(1);
  }
}

// Execute the function
seedDB();