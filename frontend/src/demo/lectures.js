// The demo's lectures: openly licensed MIT OpenCourseWare recordings, processed once with the real
// pipeline (demo/build_data.py writes data/<slug>.json from the CLI outputs).
import qp1 from "./data/qp1.json";
import alg1 from "./data/alg1.json";
import la1 from "./data/la1.json";

const CC_BY_NC_SA = { name: "CC BY-NC-SA 4.0", url: "https://creativecommons.org/licenses/by-nc-sa/4.0/" };

export const LECTURES = [
  {
    slug: "qp1",
    code: "8.04",
    preview: 10, // cue shown under the line before anyone points at it
    data: qp1,
    youtube_id: "lZ3bPUKo5zc",
    title: "Introduction to Superposition",
    instructor: "Prof. Allan Adams",
    course: "Quantum Physics I, Spring 2013",
    ocw_url: "https://ocw.mit.edu/courses/8-04-quantum-physics-i-spring-2013/resources/lecture-1/",
    licence: CC_BY_NC_SA,
  },
  {
    slug: "alg1",
    code: "6.006",
    preview: 9,
    data: alg1,
    youtube_id: "ZA-tUyM_y7s",
    title: "Algorithms and Computation",
    instructor: "Dr. Jason Ku",
    course: "Introduction to Algorithms, Spring 2020",
    ocw_url: "https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/resources/lecture-1-algorithms-and-computation/",
    licence: CC_BY_NC_SA,
  },
  {
    slug: "la1",
    code: "18.06",
    preview: 11,
    data: la1,
    youtube_id: "J7DzL2_Na80",
    title: "The Geometry of Linear Equations",
    instructor: "Prof. Gilbert Strang",
    course: "Linear Algebra, Spring 2010 (recorded 1999)",
    ocw_url: "https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/resources/lecture-1-the-geometry-of-linear-equations/",
    licence: CC_BY_NC_SA,
  },
];
